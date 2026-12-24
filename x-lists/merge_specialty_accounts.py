#!/usr/bin/env python3
"""Merge ConferenceHype specialty X marketing lists into one master CSV.

Sources are the Story Generator, Broadcasts, and Abstracts copies, plus the
current master so an account is never dropped just because one copy omitted it.
Rows match on handle, case-insensitive. No new accounts are invented.

A source copy that is invalid or clearly truncated is skipped and reported
instead of failing the merge. The master is still rewritten from the remaining
valid copies plus the previous master.
"""

from __future__ import annotations

import argparse
import csv
import io
import sys
import tempfile
from collections import OrderedDict
from datetime import date, datetime
from pathlib import Path

COLUMNS = [
    "specialty",
    "disease_tags",
    "handle",
    "name",
    "role/affiliation",
    "why_prominent",
    "last_original_post_date",
    "verified_status",
    "confirmed_on",
    "last_tagged",
]
DATE_COLUMNS = ("last_tagged", "last_original_post_date", "confirmed_on")
CONFLICT_COLUMNS = ("name", "specialty", "role/affiliation")
TEXT_COLUMNS = (
    "specialty",
    "disease_tags",
    "name",
    "role/affiliation",
    "why_prominent",
    "verified_status",
)
SOURCE_FILES = (
    ("stories", "stories.csv"),
    ("broadcasts", "broadcasts.csv"),
    ("abstracts", "abstracts.csv"),
)
CONFLICT_FIELDS = [
    "handle",
    "field",
    "kept_value",
    "other_values",
    "sources",
]
PLACEHOLDER_TEXTS = {
    "placeholder_will_be_replaced",
    "see local",
    "placeholder",
    "todo",
    "tbd",
}
# Working copies are meant to be full lists. A copy with fewer than half of the
# master's accounts is treated as a truncated upload, not as a normal omission.
PARTIAL_MIN_MASTER = 20
PARTIAL_MIN_RATIO = 0.5
REPORT_FILENAME = "merge-report.txt"


class InvalidSource(ValueError):
    """A source copy cannot be used in the merge."""


def repo_root() -> Path:
    return Path(__file__).resolve().parent.parent


def lists_dir() -> Path:
    return Path(__file__).resolve().parent


def normalize_handle(value: str) -> str:
    return (value or "").strip().lstrip("@").lower()


def clean(value: str | None) -> str:
    return (value or "").strip()


def parse_date(value: str) -> date | None:
    text = clean(value)
    if not text:
        return None
    for fmt in ("%Y-%m-%d", "%Y/%m/%d", "%m/%d/%Y"):
        try:
            return datetime.strptime(text, fmt).date()
        except ValueError:
            continue
    return None


def completeness(value: str) -> tuple[int, int, int]:
    text = clean(value)
    if not text:
        return (0, 0, 0)
    return (1, len(text), len(text.split()))


def more_complete(left: str, right: str) -> str:
    left_text = clean(left)
    right_text = clean(right)
    if not left_text:
        return right_text
    if not right_text:
        return left_text
    left_norm = left_text.casefold()
    right_norm = right_text.casefold()
    if left_norm == right_norm:
        return left_text if completeness(left_text) >= completeness(right_text) else right_text
    if left_norm in right_norm:
        return right_text
    if right_norm in left_norm:
        return left_text
    if completeness(right_text) > completeness(left_text):
        return right_text
    return left_text


def most_recent_date(values: list[str]) -> str:
    best_raw = ""
    best_date: date | None = None
    for raw in values:
        parsed = parse_date(raw)
        if parsed is None:
            if not best_raw and clean(raw):
                best_raw = clean(raw)
            continue
        if best_date is None or parsed > best_date:
            best_date = parsed
            best_raw = parsed.isoformat()
    return best_raw


def placeholder_reason(text: str) -> str | None:
    stripped = text.strip()
    if not stripped:
        return "file is empty"
    first_line = stripped.splitlines()[0].strip()
    folded = stripped.casefold()
    first_folded = first_line.casefold()
    if folded in PLACEHOLDER_TEXTS or first_folded in PLACEHOLDER_TEXTS:
        return f"placeholder text {stripped.splitlines()[0]!r}"
    if "," not in first_line and first_folded not in {column.casefold() for column in COLUMNS}:
        return f"placeholder or non-CSV text {first_line!r}"
    return None


def read_csv(path: Path) -> list[dict[str, str]]:
    if not path.exists():
        raise FileNotFoundError(f"Missing list file: {path}")
    try:
        raw_text = path.read_text(encoding="utf-8-sig")
    except UnicodeDecodeError as exc:
        raise ValueError(f"{path} is not valid UTF-8 text") from exc

    placeholder = placeholder_reason(raw_text)
    if placeholder:
        raise ValueError(f"{path} {placeholder}")

    with path.open(newline="", encoding="utf-8-sig") as handle:
        reader = csv.reader(handle)
        try:
            header = next(reader)
        except StopIteration as exc:
            raise ValueError(f"{path} has no header row") from exc
        except csv.Error as exc:
            raise ValueError(f"{path} is not readable CSV: {exc}") from exc

        fieldnames = [clean(name) for name in header]
        if not fieldnames or fieldnames == [""]:
            raise ValueError(f"{path} has no header row")
        missing = [column for column in COLUMNS if column not in fieldnames]
        extra = [column for column in fieldnames if column not in COLUMNS]
        if missing or extra:
            raise ValueError(
                f"{path} columns {fieldnames!r} do not match expected {COLUMNS!r}"
            )

        rows = []
        try:
            for index, raw_row in enumerate(reader, start=2):
                if not any(clean(cell) for cell in raw_row):
                    continue
                if len(raw_row) != len(fieldnames):
                    raise ValueError(
                        f"{path}:{index} is truncated or malformed: "
                        f"expected {len(fieldnames)} columns, found {len(raw_row)}"
                    )
                raw = {
                    fieldnames[offset]: raw_row[offset] for offset in range(len(fieldnames))
                }
                row = {column: clean(raw.get(column, "")) for column in COLUMNS}
                if not any(row.values()):
                    continue
                if not normalize_handle(row["handle"]):
                    raise ValueError(f"{path}:{index} is missing a handle")
                rows.append(row)
        except csv.Error as exc:
            raise ValueError(f"{path} is not readable CSV: {exc}") from exc
        return rows


def read_source_csv(path: Path, master_count: int | None) -> list[dict[str, str]]:
    if not path.exists():
        raise InvalidSource("file is missing")
    try:
        rows = read_csv(path)
    except (OSError, ValueError) as exc:
        message = str(exc)
        path_text = str(path)
        if message.startswith(path_text):
            rest = message[len(path_text) :]
            if rest.startswith(":"):
                message = "row " + rest[1:].lstrip()
            else:
                message = rest.lstrip(": ").strip()
        raise InvalidSource(message or str(exc)) from exc

    if not rows:
        raise InvalidSource("file has a header but no account rows")

    source_count = len({normalize_handle(row["handle"]) for row in rows})
    if (
        master_count is not None
        and master_count >= PARTIAL_MIN_MASTER
        and source_count < master_count * PARTIAL_MIN_RATIO
    ):
        raise InvalidSource(
            f"partial or truncated copy with {source_count} accounts; "
            f"master has {master_count}"
        )
    return rows


def write_csv(path: Path, rows: list[dict[str, str]], fieldnames: list[str]) -> None:
    buffer = io.StringIO()
    writer = csv.DictWriter(
        buffer,
        fieldnames=fieldnames,
        extrasaction="ignore",
        lineterminator="\n",
        quoting=csv.QUOTE_MINIMAL,
    )
    writer.writeheader()
    for row in rows:
        writer.writerow({column: row.get(column, "") for column in fieldnames})
    path.write_text(buffer.getvalue(), encoding="utf-8")


def source_priority(label: str) -> int:
    order = {"master": 0, "stories": 1, "broadcasts": 2, "abstracts": 3}
    return order.get(label, 99)


def pick_text(candidates: list[tuple[str, str]]) -> str:
    chosen = ""
    for _label, value in sorted(candidates, key=lambda item: source_priority(item[0])):
        chosen = more_complete(chosen, value)
    return chosen


def pick_handle(candidates: list[tuple[str, str]]) -> str:
    for label, value in sorted(candidates, key=lambda item: source_priority(item[0])):
        handle = clean(value).lstrip("@")
        if handle:
            return handle
    return ""


def distinct_values(candidates: list[tuple[str, str]]) -> list[str]:
    seen: OrderedDict[str, str] = OrderedDict()
    for _label, value in candidates:
        text = clean(value)
        if not text:
            continue
        key = text.casefold()
        if key not in seen:
            seen[key] = text
    return list(seen.values())


def merge_rows(
    grouped: dict[str, list[tuple[str, dict[str, str]]]],
    order: list[str],
) -> tuple[list[dict[str, str]], list[dict[str, str]]]:
    merged: list[dict[str, str]] = []
    conflicts: list[dict[str, str]] = []

    for key in order:
        copies = grouped[key]
        row: dict[str, str] = {column: "" for column in COLUMNS}
        row["handle"] = pick_handle([(label, copy["handle"]) for label, copy in copies])

        for column in TEXT_COLUMNS:
            candidates = [(label, copy[column]) for label, copy in copies]
            row[column] = pick_text(candidates)
            values = distinct_values(candidates)
            if column in CONFLICT_COLUMNS and len(values) > 1:
                conflicts.append(
                    {
                        "handle": row["handle"],
                        "field": column,
                        "kept_value": row[column],
                        "other_values": " | ".join(values),
                        "sources": ", ".join(
                            f"{label}={clean(copy[column]) or '(empty)'}"
                            for label, copy in copies
                        ),
                    }
                )

        for column in DATE_COLUMNS:
            row[column] = most_recent_date([copy[column] for _label, copy in copies])

        specialties = distinct_values([(label, copy["specialty"]) for label, copy in copies])
        if len(specialties) > 1 and not any(
            item["handle"] == row["handle"] and item["field"] == "specialty" for item in conflicts
        ):
            conflicts.append(
                {
                    "handle": row["handle"],
                    "field": "specialty",
                    "kept_value": row["specialty"],
                    "other_values": " | ".join(specialties),
                    "sources": ", ".join(
                        f"{label}={clean(copy['specialty']) or '(empty)'}"
                        for label, copy in copies
                    ),
                }
            )

        merged.append(row)

    return merged, conflicts


def collect_inputs(
    directory: Path,
) -> tuple[
    dict[str, list[tuple[str, dict[str, str]]]],
    list[str],
    list[str],
    list[tuple[str, str]],
    set[str],
]:
    grouped: dict[str, list[tuple[str, dict[str, str]]]] = {}
    order: list[str] = []
    merged_sources: list[str] = []
    skipped_sources: list[tuple[str, str]] = []
    master_handles: set[str] = set()

    def add_rows(label: str, rows: list[dict[str, str]]) -> None:
        seen_in_file: dict[str, int] = {}
        for row in rows:
            key = normalize_handle(row["handle"])
            seen_in_file[key] = seen_in_file.get(key, 0) + 1
            grouped.setdefault(key, []).append((label, row))
            if key not in order:
                order.append(key)
        duplicates = [handle for handle, count in seen_in_file.items() if count > 1]
        if duplicates:
            print(
                f"{label}: collapsed duplicate handles within one file: {', '.join(duplicates)}",
                file=sys.stderr,
            )

    master_path = directory / "specialty-x-accounts.csv"
    master_count: int | None = None
    if master_path.exists():
        master_rows = read_csv(master_path)
        add_rows("master", master_rows)
        master_handles = {normalize_handle(row["handle"]) for row in master_rows}
        master_count = len(master_handles)

    for label, filename in SOURCE_FILES:
        path = directory / filename
        try:
            rows = read_source_csv(path, master_count)
        except InvalidSource as exc:
            skipped_sources.append((label, str(exc)))
            print(f"Skipping {filename}: {exc}", file=sys.stderr)
            continue
        add_rows(label, rows)
        merged_sources.append(label)
        print(f"Using {filename}: {len(rows)} accounts")

    return grouped, order, merged_sources, skipped_sources, master_handles


def validate_output(path: Path) -> int:
    rows = read_csv(path)
    handles = [normalize_handle(row["handle"]) for row in rows]
    if len(handles) != len(set(handles)):
        raise ValueError(f"{path} has duplicate handles after merge")
    specialties_by_handle = {}
    for row in rows:
        key = normalize_handle(row["handle"])
        specialties_by_handle.setdefault(key, set()).add(row["specialty"])
    multi = [handle for handle, specs in specialties_by_handle.items() if len(specs) > 1]
    if multi:
        raise ValueError(f"{path} keeps a handle in more than one specialty: {multi}")
    return len(rows)


def write_report(
    path: Path,
    merged_count: int,
    merged_sources: list[str],
    skipped_sources: list[tuple[str, str]],
    conflict_count: int,
) -> None:
    lines = [
        "Specialty X list merge report",
        f"Merged {merged_count} accounts.",
        f"Recorded {conflict_count} conflict(s).",
        "Sources:",
    ]
    skipped = {label: reason for label, reason in skipped_sources}
    for label, filename in SOURCE_FILES:
        if label in skipped:
            lines.append(f"- {filename}: skipped ({skipped[label]})")
        elif label in merged_sources:
            lines.append(f"- {filename}: merged")
        else:
            lines.append(f"- {filename}: not used")
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")


def fixture_row(handle: str, **overrides: str) -> dict[str, str]:
    row = {
        "specialty": "breast cancer",
        "disease_tags": "breast cancer",
        "handle": handle,
        "name": handle,
        "role/affiliation": "Clinic",
        "why_prominent": "Active",
        "last_original_post_date": "2026-01-01",
        "verified_status": "none",
        "confirmed_on": "2026-01-02",
        "last_tagged": "2026-01-03",
    }
    row.update(overrides)
    return row


def run_merge_rule_self_test() -> None:
    master = [
        {
            "specialty": "breast cancer",
            "disease_tags": "breast cancer",
            "handle": "DrExample",
            "name": "Example",
            "role/affiliation": "Clinic",
            "why_prominent": "Posts trials",
            "last_original_post_date": "2026-01-01",
            "verified_status": "none",
            "confirmed_on": "2026-01-02",
            "last_tagged": "2026-01-03",
        },
        {
            "specialty": "myeloma",
            "disease_tags": "myeloma",
            "handle": "KeepMe",
            "name": "Keep Me",
            "role/affiliation": "Hospital",
            "why_prominent": "Active",
            "last_original_post_date": "2026-02-01",
            "verified_status": "blue",
            "confirmed_on": "2026-02-02",
            "last_tagged": "",
        },
    ]
    stories = [
        {
            "specialty": "breast cancer",
            "disease_tags": "breast cancer",
            "handle": "drexample",
            "name": "Example, MD",
            "role/affiliation": "Clinic",
            "why_prominent": "Posts trials",
            "last_original_post_date": "2026-03-01",
            "verified_status": "none",
            "confirmed_on": "2026-01-02",
            "last_tagged": "2026-04-01",
        }
    ]
    broadcasts = [
        {
            "specialty": "breast oncology",
            "disease_tags": "breast cancer",
            "handle": "DrExample",
            "name": "Example",
            "role/affiliation": "Director of Breast Oncology, Example Clinic",
            "why_prominent": "Posts trials",
            "last_original_post_date": "2026-01-15",
            "verified_status": "none",
            "confirmed_on": "2026-05-01",
            "last_tagged": "2026-01-03",
        }
    ]
    abstracts = [
        {
            "specialty": "breast cancer",
            "disease_tags": "breast cancer",
            "handle": "NewAccount",
            "name": "New Account",
            "role/affiliation": "University",
            "why_prominent": "Meeting coverage",
            "last_original_post_date": "2026-06-01",
            "verified_status": "none",
            "confirmed_on": "2026-06-02",
            "last_tagged": "2026-06-03",
        }
    ]

    grouped: dict[str, list[tuple[str, dict[str, str]]]] = {}
    order: list[str] = []
    for label, rows in (
        ("master", master),
        ("stories", stories),
        ("broadcasts", broadcasts),
        ("abstracts", abstracts),
    ):
        for row in rows:
            key = normalize_handle(row["handle"])
            grouped.setdefault(key, []).append((label, row))
            if key not in order:
                order.append(key)

    merged, conflicts = merge_rows(grouped, order)
    by_handle = {normalize_handle(row["handle"]): row for row in merged}

    assert [normalize_handle(row["handle"]) for row in merged] == [
        "drexample",
        "keepme",
        "newaccount",
    ]
    example = by_handle["drexample"]
    assert example["handle"] == "DrExample"
    assert example["name"] == "Example, MD"
    assert example["role/affiliation"] == "Director of Breast Oncology, Example Clinic"
    assert example["specialty"] == "breast oncology"
    assert example["last_original_post_date"] == "2026-03-01"
    assert example["confirmed_on"] == "2026-05-01"
    assert example["last_tagged"] == "2026-04-01"
    assert "keepme" in by_handle
    assert "newaccount" in by_handle
    conflict_fields = {(item["handle"].lower(), item["field"]) for item in conflicts}
    assert ("drexample", "name") in conflict_fields
    assert ("drexample", "specialty") in conflict_fields
    assert ("drexample", "role/affiliation") in conflict_fields


def _write_fixture_dir(
    directory: Path,
    master: list[dict[str, str]],
    stories: list[dict[str, str]] | str,
    broadcasts: list[dict[str, str]] | str,
    abstracts: list[dict[str, str]] | str,
) -> None:
    write_csv(directory / "specialty-x-accounts.csv", master, COLUMNS)
    for filename, payload in (
        ("stories.csv", stories),
        ("broadcasts.csv", broadcasts),
        ("abstracts.csv", abstracts),
    ):
        path = directory / filename
        if isinstance(payload, str):
            path.write_text(payload, encoding="utf-8")
        else:
            write_csv(path, payload, COLUMNS)


def _merged_handles(directory: Path) -> list[str]:
    return [normalize_handle(row["handle"]) for row in read_csv(directory / "specialty-x-accounts.csv")]


def run_source_validation_self_test() -> None:
    master = [
        fixture_row("DrExample"),
        fixture_row("KeepMe", specialty="myeloma", disease_tags="myeloma"),
        fixture_row("ThirdDoc", specialty="myeloma", disease_tags="myeloma"),
    ]
    full_copy = [dict(row) for row in master]
    updated_stories = [dict(row) for row in master]
    updated_stories[0]["last_tagged"] = "2026-07-01"
    updated_stories[0]["name"] = "Example, MD"

    with tempfile.TemporaryDirectory() as tmp:
        directory = Path(tmp)
        _write_fixture_dir(
            directory,
            master,
            "PLACEHOLDER_WILL_BE_REPLACED\n",
            full_copy,
            full_copy,
        )
        grouped, order, merged_sources, skipped, master_handles = collect_inputs(directory)
        merged, conflicts = merge_rows(grouped, order)
        assert [label for label, _reason in skipped] == ["stories"]
        assert "placeholder" in skipped[0][1]
        assert merged_sources == ["broadcasts", "abstracts"]
        assert {normalize_handle(row["handle"]) for row in merged} == master_handles
        assert len(merged) == 3

        write_csv(directory / "specialty-x-accounts.csv", merged, COLUMNS)
        write_csv(directory / "merge-conflicts.csv", conflicts, CONFLICT_FIELDS)
        write_report(
            directory / REPORT_FILENAME,
            len(merged),
            merged_sources,
            skipped,
            len(conflicts),
        )
        report = (directory / REPORT_FILENAME).read_text(encoding="utf-8")
        assert "stories.csv: skipped" in report
        assert "broadcasts.csv: merged" in report

    with tempfile.TemporaryDirectory() as tmp:
        directory = Path(tmp)
        truncated = (
            "specialty,disease_tags,handle,name,role/affiliation,why_prominent,"
            "last_original_post_date,verified_status,confirmed_on,last_tagged\n"
            "breast cancer,breast cancer,DrExample,Example,Clinic,Active,2026-01-01,none,2026-01-02,2026-01-03\n"
            "myeloma,myeloma,KeepMe,Keep Me,Hospital"
        )
        _write_fixture_dir(directory, master, full_copy, truncated, "see local\n")
        grouped, order, merged_sources, skipped, master_handles = collect_inputs(directory)
        merged, _conflicts = merge_rows(grouped, order)
        skipped_labels = {label: reason for label, reason in skipped}
        assert set(skipped_labels) == {"broadcasts", "abstracts"}
        assert "truncated" in skipped_labels["broadcasts"] or "malformed" in skipped_labels["broadcasts"]
        assert "placeholder" in skipped_labels["abstracts"] or "non-CSV" in skipped_labels["abstracts"]
        assert merged_sources == ["stories"]
        assert {normalize_handle(row["handle"]) for row in merged} == master_handles
        assert len(merged) == 3

    large_master = [fixture_row(f"Account{index:02d}") for index in range(40)]
    one_row_copy = [dict(large_master[0])]
    nearly_full = [dict(row) for row in large_master[:-1]]
    updated_full = [dict(row) for row in large_master]
    updated_full[0]["last_tagged"] = "2026-08-01"
    updated_full.append(fixture_row("BrandNew", last_tagged="2026-08-02"))

    with tempfile.TemporaryDirectory() as tmp:
        directory = Path(tmp)
        _write_fixture_dir(directory, large_master, one_row_copy, nearly_full, updated_full)
        grouped, order, merged_sources, skipped, master_handles = collect_inputs(directory)
        merged, _conflicts = merge_rows(grouped, order)
        skipped_labels = {label: reason for label, reason in skipped}
        assert "stories" in skipped_labels
        assert "partial or truncated" in skipped_labels["stories"]
        assert merged_sources == ["broadcasts", "abstracts"]
        handles = {normalize_handle(row["handle"]) for row in merged}
        assert master_handles <= handles
        assert "account39" in handles
        assert "brandnew" in handles
        by_handle = {normalize_handle(row["handle"]): row for row in merged}
        assert by_handle["account00"]["last_tagged"] == "2026-08-01"
        assert len(merged) == 41

    with tempfile.TemporaryDirectory() as tmp:
        directory = Path(tmp)
        _write_fixture_dir(
            directory,
            master,
            updated_stories,
            "PLACEHOLDER_WILL_BE_REPLACED\n",
            "see local\n",
        )
        merge_directory(directory)
        handles = _merged_handles(directory)
        assert handles == ["drexample", "keepme", "thirddoc"]
        merged_rows = {
            normalize_handle(row["handle"]): row
            for row in read_csv(directory / "specialty-x-accounts.csv")
        }
        assert merged_rows["drexample"]["last_tagged"] == "2026-07-01"
        assert merged_rows["drexample"]["name"] == "Example, MD"
        report = (directory / REPORT_FILENAME).read_text(encoding="utf-8")
        assert "stories.csv: merged" in report
        assert "broadcasts.csv: skipped" in report
        assert "abstracts.csv: skipped" in report


def run_self_test() -> None:
    run_merge_rule_self_test()
    run_source_validation_self_test()
    print("self-test passed")


def merge_directory(directory: Path) -> int:
    grouped, order, merged_sources, skipped_sources, master_handles = collect_inputs(directory)
    merged, conflicts = merge_rows(grouped, order)

    merged_handles = {normalize_handle(row["handle"]) for row in merged}
    missing = sorted(master_handles - merged_handles)
    if missing:
        raise ValueError(
            "merge dropped master accounts: " + ", ".join(missing)
        )

    master_path = directory / "specialty-x-accounts.csv"
    conflicts_path = directory / "merge-conflicts.csv"
    report_path = directory / REPORT_FILENAME
    write_csv(master_path, merged, COLUMNS)
    write_csv(conflicts_path, conflicts, CONFLICT_FIELDS)
    count = validate_output(master_path)
    write_report(report_path, count, merged_sources, skipped_sources, len(conflicts))

    print(f"Merged {count} accounts into {master_path}")
    print(f"Recorded {len(conflicts)} conflict(s) in {conflicts_path}")
    if skipped_sources:
        print(f"Skipped {len(skipped_sources)} invalid source copy(ies); see {report_path}")
        for label, reason in skipped_sources:
            print(f"skipped {label}: {reason}")
    else:
        print(f"All source copies were merged; see {report_path}")
    if conflicts:
        for item in conflicts:
            print(
                f"conflict {item['handle']} {item['field']}: kept {item['kept_value']!r} "
                f"from {item['other_values']}"
            )
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--dir",
        type=Path,
        default=lists_dir(),
        help="Directory containing the specialty X CSV files",
    )
    parser.add_argument(
        "--self-test",
        action="store_true",
        help="Run merge-rule checks and exit",
    )
    args = parser.parse_args()

    if args.self_test:
        run_self_test()
        return 0

    return merge_directory(args.dir)


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as exc:  # noqa: BLE001 - CLI surface
        print(f"merge failed: {exc}", file=sys.stderr)
        raise SystemExit(1)

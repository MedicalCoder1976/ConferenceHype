#!/usr/bin/env python3
"""Merge ConferenceHype specialty X marketing lists into one master CSV.

Sources are the Story Generator, Broadcasts, and Abstracts copies, plus the
current master so an account is never dropped just because one copy omitted it.
Rows match on handle, case-insensitive. No new accounts are invented.
"""

from __future__ import annotations

import argparse
import csv
import io
import sys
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


def read_csv(path: Path) -> list[dict[str, str]]:
    if not path.exists():
        raise FileNotFoundError(f"Missing list file: {path}")
    with path.open(newline="", encoding="utf-8-sig") as handle:
        reader = csv.DictReader(handle)
        if reader.fieldnames is None:
            raise ValueError(f"{path} has no header row")
        missing = [column for column in COLUMNS if column not in reader.fieldnames]
        extra = [column for column in reader.fieldnames if column not in COLUMNS]
        if missing or extra:
            raise ValueError(
                f"{path} columns {reader.fieldnames!r} do not match expected {COLUMNS!r}"
            )
        rows = []
        for index, raw in enumerate(reader, start=2):
            row = {column: clean(raw.get(column, "")) for column in COLUMNS}
            if not any(row.values()):
                continue
            if not normalize_handle(row["handle"]):
                raise ValueError(f"{path}:{index} is missing a handle")
            rows.append(row)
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


def collect_inputs(directory: Path) -> tuple[dict[str, list[tuple[str, dict[str, str]]]], list[str]]:
    grouped: dict[str, list[tuple[str, dict[str, str]]]] = {}
    order: list[str] = []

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
    if master_path.exists():
        add_rows("master", read_csv(master_path))

    for label, filename in SOURCE_FILES:
        add_rows(label, read_csv(directory / filename))

    return grouped, order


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


def run_self_test() -> None:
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
    print("self-test passed")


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

    directory = args.dir
    grouped, order = collect_inputs(directory)
    merged, conflicts = merge_rows(grouped, order)

    master_path = directory / "specialty-x-accounts.csv"
    conflicts_path = directory / "merge-conflicts.csv"
    write_csv(master_path, merged, COLUMNS)
    write_csv(conflicts_path, conflicts, CONFLICT_FIELDS)
    count = validate_output(master_path)

    print(f"Merged {count} accounts into {master_path}")
    print(f"Recorded {len(conflicts)} conflict(s) in {conflicts_path}")
    if conflicts:
        for item in conflicts:
            print(
                f"conflict {item['handle']} {item['field']}: kept {item['kept_value']!r} "
                f"from {item['other_values']}"
            )
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as exc:  # noqa: BLE001 - CLI surface
        print(f"merge failed: {exc}", file=sys.stderr)
        raise SystemExit(1)

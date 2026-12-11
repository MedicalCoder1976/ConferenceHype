#!/usr/bin/env bash
# Builds the concat list for a narrated program block (program-1 / program-2)
# of the Hematology Marathon Broadcast from the shard artifacts rendered by
# hematology-marathon-programs.yml, in segment order.
#
# Usage: ash-marathon-program.sh DATE BLOCK WORK_DIR
# Writes WORK_DIR/concat.txt and WORK_DIR/program_seconds. Missing shards are skipped (the stream loops the
# program if it runs short). Exits 3 when no shard is available at all, so the
# workflow can fall back to the day's video lineup.
# Env: GH_TOKEN (actions: read), GITHUB_REPOSITORY, BLOCK_SECONDS
set -uo pipefail

DATE="$1"; BLOCK="$2"; WORK="$3"
mkdir -p "$WORK/program"; : > "$WORK/concat.txt"
TOTAL=0; HAVE=0; WANT=0

gh api --paginate "repos/${GITHUB_REPOSITORY}/actions/artifacts?per_page=100" \
  --jq '.artifacts[] | select(.expired == false) | "\(.name)\t\(.id)"' > "$WORK/artifacts.tsv" \
  || { echo "::warning::Could not list artifacts"; : > "$WORK/artifacts.tsv"; }

{
  echo "### Hematology Marathon Broadcast: $BLOCK program for $DATE"
  echo ""
  echo "| # | Segment | Voice | Minutes |"
  echo "|---|---|---|---|"
} >> "${GITHUB_STEP_SUMMARY:-/dev/null}"

while IFS=$'\t' read -r INDEX NAME; do
  WANT=$((WANT + 1))
  AID="$(awk -F'\t' -v n="$NAME" '$1 == n { print $2; exit }' "$WORK/artifacts.tsv")"
  D="$WORK/program/$INDEX"; mkdir -p "$D"
  if [ -z "$AID" ]; then echo "::warning::Shard $INDEX ($NAME) has not been rendered; skipping it."; continue; fi
  if ! gh api "repos/${GITHUB_REPOSITORY}/actions/artifacts/${AID}/zip" > "$D/a.zip" \
     || ! unzip -q -o "$D/a.zip" -d "$D"; then
    echo "::warning::Shard $INDEX ($NAME): download failed; skipping it."; continue
  fi
  rm -f "$D/a.zip"
  HAVE=$((HAVE + 1))
  while IFS=$'\t' read -r NUM SECS PERSONA TITLE; do
    [ -s "$D/$NUM.mp4" ] || continue
    echo "file '$(realpath "$D/$NUM.mp4")'" >> "$WORK/concat.txt"
    TOTAL=$((TOTAL + SECS))
    echo "| $NUM | $TITLE | $PERSONA | $((SECS / 60)) |" >> "${GITHUB_STEP_SUMMARY:-/dev/null}"
  done < "$D/segments.tsv"
done < <(npx tsx scripts/ash-marathon/programs.ts shards "$DATE" "$BLOCK")

echo "$TOTAL" > "$WORK/program_seconds"
echo "Program $DATE $BLOCK: $HAVE of $WANT shards, $((TOTAL / 60)) min of ${BLOCK_SECONDS:-10800}s"
if [ ! -s "$WORK/concat.txt" ]; then
  echo "::warning::No rendered segment is available for $DATE $BLOCK."
  exit 3
fi
if [ "$TOTAL" -lt "${BLOCK_SECONDS:-10800}" ]; then
  echo "::warning::The program runs $((TOTAL / 60)) min; it will loop to fill the 3 hours."
fi

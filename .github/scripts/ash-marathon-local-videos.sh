#!/usr/bin/env bash
# Collects the channel's original rendered Story videos from this repo's own
# GitHub Actions artifacts (meeting-watch-broadcast.yml keeps each render as
# "meeting-watch-narration-review" for 14 days), so the marathon does not
# depend on downloading from YouTube, which blocks GitHub's runners (HTTP 429/403).
#
# Each artifact holds the rendered mp4 and narration-audit.json, whose
# broadcastId is the meeting_watch_broadcasts row; that row has the
# YouTube video id. Only videos in the playlist catalog (public uploads) are
# kept.
#
# Usage: ash-marathon-local-videos.sh PLAYLIST_JSON OUT_DIR
# Writes OUT_DIR/<videoId>.mp4 and OUT_DIR/index.tsv (videoId \t path).
# Env: GH_TOKEN (actions: read), GITHUB_REPOSITORY,
#      NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
# Never fails the job: with no artifacts it just writes an empty index.
set -uo pipefail

PLAYLIST="$1"; OUT="$2"
mkdir -p "$OUT"; : > "$OUT/index.tsv"
TMP="$(mktemp -d)"
jq -r '.catalog[].video_id' "$PLAYLIST" | sort -u > "$TMP/catalog.txt"

gh api --paginate "repos/${GITHUB_REPOSITORY}/actions/artifacts?per_page=100&name=meeting-watch-narration-review" \
  --jq '.artifacts[] | select(.expired == false) | .id' > "$TMP/ids.txt" 2> "$TMP/list.err" \
  || { echo "::warning::Could not list artifacts: $(head -c 300 "$TMP/list.err")"; exit 0; }
echo "$(wc -l < "$TMP/ids.txt") Story render artifacts available"

FOUND=0
while read -r AID; do
  [ -n "$AID" ] || continue
  D="$TMP/a-$AID"; mkdir -p "$D"
  if ! gh api "repos/${GITHUB_REPOSITORY}/actions/artifacts/${AID}/zip" > "$D/a.zip" 2>/dev/null \
     || ! unzip -q -o "$D/a.zip" -d "$D" 2>/dev/null; then
    echo "artifact $AID: download failed"; rm -rf "$D"; continue
  fi
  AUDIT="$(find "$D" -name narration-audit.json | head -n 1)"
  MP4="$(find "$D" -name '*.mp4' | head -n 1)"
  BID="$( [ -n "$AUDIT" ] && jq -r '.broadcastId // empty' "$AUDIT")"
  if [ -z "$MP4" ] || [ -z "$BID" ]; then echo "artifact $AID: no video or broadcast id"; rm -rf "$D"; continue; fi
  VID="$(curl --fail --silent --show-error --get "${NEXT_PUBLIC_SUPABASE_URL}/rest/v1/meeting_watch_broadcasts" \
    -H "apikey: ${SUPABASE_SERVICE_ROLE_KEY}" -H "Authorization: Bearer ${SUPABASE_SERVICE_ROLE_KEY}" \
    --data-urlencode "select=youtube_video_id" --data-urlencode "id=eq.${BID}" | jq -r '.[0].youtube_video_id // empty')"
  if [ -z "$VID" ]; then echo "artifact $AID: no YouTube id recorded"; rm -rf "$D"; continue; fi
  if ! grep -qxF -e "$VID" "$TMP/catalog.txt"; then echo "artifact $AID: $VID is not a public catalog video"; rm -rf "$D"; continue; fi
  if [ ! -s "$OUT/$VID.mp4" ]; then
    mv "$MP4" "$OUT/$VID.mp4"
    printf '%s\t%s\n' "$VID" "$(realpath "$OUT/$VID.mp4")" >> "$OUT/index.tsv"
    FOUND=$((FOUND + 1))
  fi
  rm -rf "$D"
done < "$TMP/ids.txt"
rm -rf "$TMP"
echo "Local originals found for $FOUND catalog videos"

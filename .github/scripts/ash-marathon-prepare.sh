#!/usr/bin/env bash
# Downloads one ASH marathon day's videos from the ConferenceHype YouTube
# channel and normalizes them to one identical encoding, so the stream step can
# play them back to back with `-c copy` (no live re-encode, no glitches at the
# joins). Pads any time left in the 3-hour block with the fallback loop.
#
# Usage: ash-marathon-prepare.sh PLAYLIST_JSON DAY_DATE WORK_DIR
# Env:   BLOCK_SECONDS (default 10800), YTDLP_COOKIES_FILE (optional),
#        MAX_ITEMS (optional, for dry runs)
set -euo pipefail

PLAYLIST="$1"; DAY="$2"; WORK="$3"
BLOCK_SECONDS="${BLOCK_SECONDS:-10800}"
FALLBACK="${FALLBACK_VIDEO:-public/rendered/fallback-loop.mp4}"
mkdir -p "$WORK/raw" "$WORK/norm"

# One encoding for every file: 1280x720 30fps H.264 (2 s GOP, as YouTube and
# X require), AAC 48 kHz stereo.
normalize() {
  local in="$1" out="$2"; shift 2
  local extra_in=() audio_map=(-map 0:a:0)
  if ! ffprobe -v error -select_streams a -show_entries stream=index -of csv=p=0 "$in" | grep -q .; then
    # Silent source: add a silent track so every file has the same streams.
    extra_in=(-f lavfi -i anullsrc=r=48000:cl=stereo)
    audio_map=(-map 1:a:0 -shortest)
  fi
  ffmpeg -hide_banner -loglevel error -nostdin -y "$@" -i "$in" "${extra_in[@]}" \
    -map 0:v:0 "${audio_map[@]}" \
    -vf "scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2:color=black,fps=30,format=yuv420p,setsar=1" \
    -af "aresample=48000:async=1,aformat=channel_layouts=stereo" \
    -c:v libx264 -preset veryfast -profile:v high -level 4.1 -b:v 3000k -maxrate 3500k -bufsize 7000k \
    -g 60 -keyint_min 60 -sc_threshold 0 \
    -c:a aac -b:a 160k -ar 48000 -ac 2 \
    -movflags +faststart -video_track_timescale 15360 "$out"
}

jq -e --arg d "$DAY" '.days[] | select(.date == $d)' "$PLAYLIST" > "$WORK/day.json" \
  || { echo "::error::No playlist entry for $DAY in $PLAYLIST"; exit 1; }
LIMIT="${MAX_ITEMS:-100000}"
COOKIES=()
if [ -n "${YTDLP_COOKIES_FILE:-}" ] && [ -s "${YTDLP_COOKIES_FILE}" ]; then COOKIES=(--cookies "$YTDLP_COOKIES_FILE"); fi

: > "$WORK/concat.txt"
: > "$WORK/lineup.tsv"
TOTAL=0
INDEX=0
while IFS=$'\t' read -r ORDER VIDEO_ID TITLE; do
  INDEX=$((INDEX + 1))
  [ "$INDEX" -gt "$LIMIT" ] && break
  echo "::group::[$ORDER] $TITLE ($VIDEO_ID)"
  RAW=""
  for attempt in 1 2 3; do
    if yt-dlp --no-progress --no-playlist "${COOKIES[@]}" \
        -f "bv*[height<=720]+ba/b[height<=720]/bv*+ba/b" --merge-output-format mkv \
        -o "$WORK/raw/$VIDEO_ID.%(ext)s" "https://www.youtube.com/watch?v=$VIDEO_ID"; then
      RAW="$(ls "$WORK/raw/$VIDEO_ID".* 2>/dev/null | head -n 1 || true)"
      [ -n "$RAW" ] && break
    fi
    echo "Download attempt $attempt failed; retrying in $((attempt * 20))s" >&2
    sleep $((attempt * 20))
  done
  if [ -z "$RAW" ]; then
    echo "::warning::Skipping $VIDEO_ID ($TITLE): download failed after 3 attempts"
    echo "::endgroup::"; continue
  fi
  OUT="$WORK/norm/$(printf '%03d' "$ORDER")-$VIDEO_ID.mp4"
  if ! normalize "$RAW" "$OUT"; then
    echo "::warning::Skipping $VIDEO_ID ($TITLE): ffmpeg normalize failed"
    rm -f "$RAW"; echo "::endgroup::"; continue
  fi
  rm -f "$RAW"  # keep runner disk usage to the normalized copies only
  DUR="$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$OUT" | cut -d. -f1)"
  if [ $((TOTAL + DUR)) -gt "$BLOCK_SECONDS" ]; then
    echo "::warning::Skipping $VIDEO_ID: would overrun the block"; rm -f "$OUT"; echo "::endgroup::"; continue
  fi
  TOTAL=$((TOTAL + DUR))
  echo "file '$(realpath "$OUT")'" >> "$WORK/concat.txt"
  printf '%s\t%s\t%s\t%s\n' "$ORDER" "$VIDEO_ID" "$DUR" "$TITLE" >> "$WORK/lineup.tsv"
  echo "OK: ${DUR}s, running total ${TOTAL}s"
  echo "::endgroup::"
done < <(jq -r '.items[] | [.order, .video_id, (.title | gsub("[\t\n]"; " "))] | @tsv' "$WORK/day.json")

if [ "$TOTAL" -eq 0 ] && [ -z "${MAX_ITEMS:-}" ]; then
  echo "::error::No video could be downloaded for $DAY. If yt-dlp reported 'Sign in to confirm you're not a bot', add a YTDLP_COOKIES secret (see docs/process/ash-2026-marathon.md)."
  exit 1
fi

# Fill the rest of the 3 hours with the station's fallback loop so the stream
# runs the full block and ends cleanly.
REMAINING=$((BLOCK_SECONDS - TOTAL))
if [ "$REMAINING" -gt 5 ] && [ -z "${MAX_ITEMS:-}" ]; then
  echo "Padding ${REMAINING}s with $FALLBACK"
  normalize "$FALLBACK" "$WORK/norm/999-pad.mp4" -stream_loop -1 -t "$REMAINING"
  echo "file '$(realpath "$WORK/norm/999-pad.mp4")'" >> "$WORK/concat.txt"
fi

echo "Program: ${TOTAL}s of video + padding; $(wc -l < "$WORK/lineup.tsv") videos"
cat "$WORK/lineup.tsv"
{
  echo "### Hematology marathon broadcast lineup for $DAY"
  echo ""
  echo "| # | Video | Minutes |"
  echo "|---|---|---|"
  while IFS=$'\t' read -r O V D T; do echo "| $O | [$T](https://www.youtube.com/watch?v=$V) | $((D / 60)) |"; done < "$WORK/lineup.tsv"
} >> "${GITHUB_STEP_SUMMARY:-/dev/null}"

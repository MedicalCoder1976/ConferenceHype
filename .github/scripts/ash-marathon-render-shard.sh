#!/usr/bin/env bash
# Renders one shard of a Hematology Marathon narrated program: each Story JSON
# file becomes one segment video (scripts/render-hour-broadcast.ts with
# STORY_FILE, no upload), normalized for the live stream.
#
# Usage: ash-marathon-render-shard.sh DATE BLOCK INDEX OUT_DIR
# Writes OUT_DIR/NNN.mp4 (NNN = the segment's file number) and OUT_DIR/segments.tsv
# (file number \t seconds \t personaId \t title). Exits non-zero if any segment
# failed, after rendering the rest.
set -uo pipefail

DATE="$1"; BLOCK="$2"; INDEX="$3"; OUT="$4"
mkdir -p "$OUT"; : > "$OUT/segments.tsv"
WORK="$(mktemp -d)"
FAILED=0

mapfile -t FILES < <(npx tsx scripts/ash-marathon/programs.ts files "$DATE" "$BLOCK" "$INDEX")
for FILE in "${FILES[@]}"; do
  NUM="$(basename "$FILE" .json)"; NUM="$(printf '%03d' "$((10#$NUM))")"
  TITLE="$(jq -r '.title' "$FILE")"
  echo "::group::Segment $NUM: $TITLE"
  RAW="$WORK/$NUM-raw.mp4"
  if STORY_FILE="$FILE" HOUR_BROADCAST_OUTPUT="$RAW" BROADCAST_TITLE="$TITLE" \
     npx tsx scripts/render-hour-broadcast.ts && [ -s "$RAW" ]; then
    # Same stream layout as the video blocks; static cards compress well, so
    # a quality target keeps the files small.
    if ffmpeg -hide_banner -loglevel error -nostdin -y -i "$RAW" \
        -map 0:v:0 -map 0:a:0 \
        -vf "scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2:color=black,fps=30,format=yuv420p,setsar=1" \
        -af "aresample=48000:async=1,aformat=channel_layouts=stereo" \
        -c:v libx264 -preset veryfast -profile:v high -level 4.1 -crf 23 -maxrate 3000k -bufsize 6000k \
        -g 60 -keyint_min 60 -sc_threshold 0 \
        -c:a aac -b:a 160k -ar 48000 -ac 2 \
        -movflags +faststart -video_track_timescale 15360 "$OUT/$NUM.mp4"; then
      SECS="$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$OUT/$NUM.mp4" | cut -d. -f1)"
      printf '%s\t%s\t%s\t%s\n' "$NUM" "$SECS" "$(jq -r '.personaId // "luna-vale"' "$FILE")" "$TITLE" >> "$OUT/segments.tsv"
      echo "Segment $NUM: ${SECS}s"
    else
      echo "::error::Segment $NUM ($FILE): normalizing failed"; FAILED=$((FAILED + 1)); rm -f "$OUT/$NUM.mp4"
    fi
  else
    echo "::error::Segment $NUM ($FILE): render failed"; FAILED=$((FAILED + 1))
  fi
  rm -f "$RAW"
  echo "::endgroup::"
done
rm -rf "$WORK"
cat "$OUT/segments.tsv"
[ "$FAILED" -eq 0 ]

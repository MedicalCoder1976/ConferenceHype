#!/usr/bin/env bash
# Draws a marathon live event's thumbnail: LIVE badge, show name, meeting line,
# block time and the channel name. Broadcast rule (operator, 2026-12-18): no
# random stream frame (it once showed the old persona voice-cycle slide).
#
# Usage: marathon-thumbnail.sh OUT.png "SHOW" "MEETINGS" "BLOCK LABEL"
# Env:   FONT_BOLD, FONT_REG (default DejaVu Sans)
set -euo pipefail
OUT="$1"; SHOW="$2"; MEET="$3"; LABEL="$4"
pick_font() { if [ -s "$1" ]; then echo "$1"; else fc-match -f '%{file}' "$2" 2>/dev/null || echo "$1"; fi; }
FB="$(pick_font "${FONT_BOLD:-/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf}" "DejaVu Sans:bold")"
FR="$(pick_font "${FONT_REG:-/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf}" "DejaVu Sans")"
T="$(mktemp -d)"; mkdir -p "$(dirname "$OUT")"
printf '%s' "LIVE" > "$T/live.txt"; printf '%s' "$SHOW" > "$T/show.txt"; printf '%s' "$MEET" > "$T/meet.txt"
printf '%s' "$LABEL" > "$T/label.txt"; printf '%s' "ConferenceHype" > "$T/brand.txt"
ffmpeg -hide_banner -loglevel error -nostdin -y -f lavfi -i "color=c=0x0b111a:s=1280x720:d=1" -frames:v 1 \
  -vf "drawbox=x=0:y=0:w=1280:h=14:color=0xE63946:t=fill,drawbox=x=0:y=706:w=1280:h=14:color=0x2EC4B6:t=fill,drawbox=x=70:y=80:w=190:h=74:color=0xE63946:t=fill,drawtext=fontfile='$FB':expansion=none:textfile='$T/live.txt':x=70+(190-tw)/2:y=96:fontsize=46:fontcolor=white,drawtext=fontfile='$FB':expansion=none:textfile='$T/show.txt':x=70:y=220:fontsize=84:fontcolor=white,drawtext=fontfile='$FB':expansion=none:textfile='$T/meet.txt':x=70:y=340:fontsize=64:fontcolor=0xFFC94D,drawtext=fontfile='$FR':expansion=none:textfile='$T/label.txt':x=70:y=450:fontsize=46:fontcolor=0xC8CDD6,drawtext=fontfile='$FB':expansion=none:textfile='$T/brand.txt':x=70:y=590:fontsize=48:fontcolor=0x2EC4B6" \
  "$OUT"
rm -rf "$T"
echo "Thumbnail: $OUT"

#!/usr/bin/env bash
# Downloads one ASH marathon day's videos from the ConferenceHype YouTube
# channel and normalizes them to one identical encoding, so the stream step can
# play them back to back with `-c copy` (no live re-encode, no glitches at the
# joins). Pads any time left in the 3-hour block with the fallback loop.
#
# Usage: ash-marathon-prepare.sh PLAYLIST_JSON DAY_DATE WORK_DIR
# Env:   BLOCK_SECONDS (default 10800), YTDLP_COOKIES_FILE (optional),
#        LOCAL_INDEX (optional, from ash-marathon-local-videos.sh: original
#        renders used instead of downloading from YouTube),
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

# Local originals (from ash-marathon-local-videos.sh): videoId -> path.
declare -A LOCAL=()
if [ -n "${LOCAL_INDEX:-}" ] && [ -s "${LOCAL_INDEX}" ]; then
  while IFS=$'\t' read -r V P; do [ -s "$P" ] && LOCAL["$V"]="$P"; done < "$LOCAL_INDEX"
fi
echo "${#LOCAL[@]} videos available locally (own renders); the rest come from YouTube"

: > "$WORK/concat.txt"
: > "$WORK/lineup.tsv"
TOTAL=0
ADDED=0
declare -A USED=()
declare -A USED_TITLE=()   # same title, different upload: air it once
YT_FAILS=0        # consecutive YouTube download failures
YT_GIVE_UP=3      # after this many in a row, YouTube is blocking us: stop trying

# add_video ORDER VIDEO_ID TITLE: get the video (local original first, then
# YouTube), normalize it and append it to the program if it fits.
add_video() {
  local ORDER="$1" VIDEO_ID="$2" TITLE="$3" RAW="" OUT DUR
  [ -n "${USED[$VIDEO_ID]:-}" ] && return 1
  local TITLE_KEY; TITLE_KEY="$(printf '%s' "$TITLE" | tr '[:upper:]' '[:lower:]' | tr -cs 'a-z0-9' ' ' | sed 's/^ *//;s/ *$//')"
  [ -n "$TITLE_KEY" ] && [ -n "${USED_TITLE[$TITLE_KEY]:-}" ] && { echo "Skipping $VIDEO_ID: same title already in this block"; return 1; }
  echo "::group::[$ORDER] $TITLE ($VIDEO_ID)"
  if [ -n "${LOCAL[$VIDEO_ID]:-}" ]; then
    RAW="${LOCAL[$VIDEO_ID]}"; echo "Using the original render from this repo's artifacts"
  elif [ "$YT_FAILS" -ge "$YT_GIVE_UP" ]; then
    echo "::warning::Skipping $VIDEO_ID ($TITLE): not available locally and YouTube is blocking downloads"
    echo "::endgroup::"; return 1
  else
    for attempt in 1 2; do
      if yt-dlp --no-progress --no-playlist "${COOKIES[@]}" \
          -f "bv*[height<=720]+ba/b[height<=720]/bv*+ba/b" --merge-output-format mkv \
          -o "$WORK/raw/$VIDEO_ID.%(ext)s" "https://www.youtube.com/watch?v=$VIDEO_ID"; then
        RAW="$(ls "$WORK/raw/$VIDEO_ID".* 2>/dev/null | head -n 1 || true)"
        [ -n "$RAW" ] && break
      fi
      [ "$attempt" -lt 2 ] && { echo "Download attempt $attempt failed; retrying in 20s" >&2; sleep 20; }
    done
    if [ -z "$RAW" ]; then
      YT_FAILS=$((YT_FAILS + 1))
      [ "$YT_FAILS" -eq "$YT_GIVE_UP" ] && echo "::warning::$YT_GIVE_UP YouTube downloads failed in a row; using only local originals from here on. Add the YTDLP_COOKIES secret to fix (docs/process/ash-2026-marathon.md)."
      echo "::warning::Skipping $VIDEO_ID ($TITLE): download failed"
      echo "::endgroup::"; return 1
    fi
    YT_FAILS=0
  fi
  OUT="$WORK/norm/$(printf '%03d' "$ORDER")-$VIDEO_ID.mp4"
  if ! normalize "$RAW" "$OUT"; then
    echo "::warning::Skipping $VIDEO_ID ($TITLE): ffmpeg normalize failed"
    [ -z "${LOCAL[$VIDEO_ID]:-}" ] && rm -f "$RAW"; echo "::endgroup::"; return 1
  fi
  [ -z "${LOCAL[$VIDEO_ID]:-}" ] && rm -f "$RAW"  # keep disk usage to normalized copies
  DUR="$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$OUT" | cut -d. -f1)"
  if [ "${LOOP_LINEUP:-}" != "1" ] && [ $((TOTAL + DUR)) -gt "$BLOCK_SECONDS" ]; then
    echo "Skipping $VIDEO_ID: would overrun the block"; rm -f "$OUT"; echo "::endgroup::"; return 1
  fi
  TOTAL=$((TOTAL + DUR)); ADDED=$((ADDED + 1)); USED[$VIDEO_ID]=1
  [ -n "$TITLE_KEY" ] && USED_TITLE[$TITLE_KEY]=1
  echo "file '$(realpath "$OUT")'" >> "$WORK/concat.txt"
  printf '%s\t%s\t%s\t%s\n' "$ORDER" "$VIDEO_ID" "$DUR" "$TITLE" >> "$WORK/lineup.tsv"
  echo "OK: ${DUR}s, running total ${TOTAL}s"
  echo "::endgroup::"
}

# LEAD_CONCAT (optional): a narrated program's concat list (ash-marathon-program.sh)
# aired before the videos. Its segments are normalized like the videos so the
# whole list streams with -c copy.
if [ -n "${LEAD_CONCAT:-}" ] && [ -s "${LEAD_CONCAT}" ]; then
  mkdir -p "$WORK/lead"; N=0; Q="'"
  while IFS= read -r LINE; do
    IN="${LINE#file $Q}"; IN="${IN%$Q}"; N=$((N + 1))
    OUT="$WORK/lead/$(printf '%03d' "$N").mp4"
    if normalize "$IN" "$OUT" && [ -s "$OUT" ]; then
      DUR="$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$OUT" | cut -d. -f1)"
      TOTAL=$((TOTAL + DUR))
      echo "file '$(realpath "$OUT")'" >> "$WORK/concat.txt"
      printf '%s\t%s\t%s\t%s\n' "L$N" "program" "$DUR" "Narrated program segment $N" >> "$WORK/lineup.tsv"
    else
      echo "::warning::Narrated segment $N could not be normalized; skipping it."
    fi
  done < "$LEAD_CONCAT"
  echo "Narrated program first: $((TOTAL / 60)) min"
fi

while IFS=$'\t' read -r ORDER VIDEO_ID TITLE; do
  [ "$ADDED" -ge "$LIMIT" ] && break
  add_video "$ORDER" "$VIDEO_ID" "$TITLE" || true
done < <(jq -r '.items[] | [.order, .video_id, (.title | gsub("[\t\n]"; " "))] | @tsv' "$WORK/day.json")

# Videos that could not be fetched leave a gap: fill it with other local
# originals, in catalog order, preferring ones not in any other day's lineup
# (only titles matching FILL_TITLE_REGEX and not FILL_EXCLUDE_REGEX, when set).
# LOOP_LINEUP=1 (Breast Cancer Marathon): no fill and no padding; the stream
# loops this lineup instead (program_seconds tells it the cycle length).
if [ "${LOOP_LINEUP:-}" != "1" ] && [ $((BLOCK_SECONDS - TOTAL)) -gt 300 ] && [ "${#LOCAL[@]}" -gt 0 ] && [ -z "${MAX_ITEMS:-}" ]; then
  echo "Filling $((BLOCK_SECONDS - TOTAL))s with other local originals"
  FILL=100
  for PASS in unscheduled scheduled; do
    while IFS=$'\t' read -r VIDEO_ID TITLE; do
      [ $((BLOCK_SECONDS - TOTAL)) -le 300 ] && break
      [ -n "${LOCAL[$VIDEO_ID]:-}" ] || continue
      FILL=$((FILL + 1))
      add_video "$FILL" "$VIDEO_ID" "$TITLE" || true
    done < <(jq -r --arg d "$DAY" --arg pass "$PASS" --arg re "${FILL_TITLE_REGEX:-}" --arg ex "${FILL_EXCLUDE_REGEX:-}" '
      ([.days[] | select(.date != $d) | .items[].video_id]) as $other
      | .catalog[] | select((.video_id as $v | any($other[]; . == $v)) == ($pass == "scheduled"))
      | select($re == "" or (.title | test($re; "i")))
      | select($ex == "" or ((.title | test($ex; "i")) | not))
      | [.video_id, (.title | gsub("[\t\n]"; " "))] | @tsv' "$PLAYLIST")
  done
fi

if [ "$TOTAL" -eq 0 ] && [ -z "${MAX_ITEMS:-}" ]; then
  echo "::error::No video is available for $DAY: none locally and YouTube blocked every download. Add the YTDLP_COOKIES secret (see docs/process/ash-2026-marathon.md)."
  exit 1
fi

# Still short (FILL_TITLE_REGEX set, i.e. hematology-only days): replay this
# block's own videos rather than air minutes of the fallback slate.
if [ -n "${FILL_TITLE_REGEX:-}" ] && [ "${LOOP_LINEUP:-}" != "1" ] && [ -z "${MAX_ITEMS:-}" ] && [ $((BLOCK_SECONDS - TOTAL)) -gt 300 ]; then
  echo "Replaying this block's videos to fill $((BLOCK_SECONDS - TOTAL))s"
  cp "$WORK/concat.txt" "$WORK/concat.first.txt"; cp "$WORK/lineup.tsv" "$WORK/lineup.first.tsv"
  REPLAYED=1
  while [ "$REPLAYED" -gt 0 ] && [ $((BLOCK_SECONDS - TOTAL)) -gt 300 ]; do
    REPLAYED=0
    while IFS=$'\t' read -r ORDER VIDEO_ID DUR TITLE <&3 && IFS= read -r LINE <&4; do
      [ "$VIDEO_ID" = "program" ] && continue
      [ $((BLOCK_SECONDS - TOTAL)) -le 300 ] && break
      [ $((TOTAL + DUR)) -gt "$BLOCK_SECONDS" ] && continue
      echo "$LINE" >> "$WORK/concat.txt"; TOTAL=$((TOTAL + DUR)); REPLAYED=1
      printf '%s\t%s\t%s\t%s\n' "R$ORDER" "$VIDEO_ID" "$DUR" "$TITLE (replay)" >> "$WORK/lineup.tsv"
    done 3< "$WORK/lineup.first.tsv" 4< "$WORK/concat.first.txt"
  done
fi

# Fill the rest of the 3 hours with the station's fallback loop so the stream
# runs the full block and ends cleanly.
REMAINING=$((BLOCK_SECONDS - TOTAL))
echo "$TOTAL" > "$WORK/program_seconds"
if [ "${LOOP_LINEUP:-}" != "1" ] && [ "$REMAINING" -gt 5 ] && [ -z "${MAX_ITEMS:-}" ]; then
  echo "Padding ${REMAINING}s with $FALLBACK"
  normalize "$FALLBACK" "$WORK/norm/999-pad.mp4" -stream_loop -1 -t "$REMAINING"
  echo "file '$(realpath "$WORK/norm/999-pad.mp4")'" >> "$WORK/concat.txt"
fi

echo "Program: ${TOTAL}s of video + padding; $(wc -l < "$WORK/lineup.tsv") videos"
cat "$WORK/lineup.tsv"
{
  echo "### ${BROADCAST_LABEL:-Hematology marathon broadcast} lineup for $DAY"
  echo ""
  echo "| # | Video | Minutes |"
  echo "|---|---|---|"
  while IFS=$'\t' read -r O V D T; do echo "| $O | [$T](https://www.youtube.com/watch?v=$V) | $((D / 60)) |"; done < "$WORK/lineup.tsv"
} >> "${GITHUB_STEP_SUMMARY:-/dev/null}"

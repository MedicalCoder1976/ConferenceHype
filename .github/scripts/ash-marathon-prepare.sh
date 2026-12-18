#!/usr/bin/env bash
# Downloads one marathon block's videos from the ConferenceHype YouTube
# channel (or this repo's own renders) and normalizes them to one identical
# encoding, so the stream step can play them back to back with `-c copy` (no
# live re-encode, no glitches at the joins).
#
# Usage: ash-marathon-prepare.sh PLAYLIST_JSON DAY_DATE WORK_DIR
# Env:   BLOCK_SECONDS (default 10800), YTDLP_COOKIES_FILE (optional),
#        LOCAL_INDEX (optional, from ash-marathon-local-videos.sh: original
#        renders used instead of downloading from YouTube),
#        MAX_ITEMS (optional, for dry runs)
#
# Broadcast rules (operator, 2026-12-18; docs/process/broadcast-rules.md):
#   OVERLAY_SHOW     the show and meeting name. When set, every video is framed
#                    with a top bar (show name + LIVE) and a caption strip with
#                    the title of the story on screen, which changes with each
#                    story, plus the subscribe line.
#   OVERLAY_HANDLES  the subscribe line under the caption.
#   HOST_ROTATION or HOST_VOICE + HOST_NAME, HOST_SPEED, HOST_INTRO,
#   HOST_BUMPER      a Kokoro voice introduces
#                    the host once at the start of the block, and a short
#                    subscribe reminder airs about every BUMPER_EVERY seconds
#                    (default 1800). Both are skipped if Kokoro is missing.
#   Time left over is filled with a branded slate (show name and subscribe
#   links), never with the old persona/voice-cycle loop.
set -euo pipefail

PLAYLIST="$1"; DAY="$2"; WORK="$3"
BLOCK_SECONDS="${BLOCK_SECONDS:-10800}"
mkdir -p "$WORK/raw" "$WORK/norm" "$WORK/text" "$WORK/cards"

OVERLAY_SHOW="${OVERLAY_SHOW:-}"
OVERLAY_HANDLES="${OVERLAY_HANDLES:-Subscribe to ConferenceHype on YouTube  |  Follow @ConferenceHype on X  |  conferencehype.com}"
pick_font() { # pick_font PATH FAMILY: the file if present, else fontconfig's match
  if [ -s "$1" ]; then echo "$1"; else fc-match -f '%{file}' "$2" 2>/dev/null || echo "$1"; fi
}
FONT_BOLD="$(pick_font "${FONT_BOLD:-/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf}" "DejaVu Sans:bold")"
FONT_REG="$(pick_font "${FONT_REG:-/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf}" "DejaVu Sans")"
if [ -n "$OVERLAY_SHOW" ]; then
  printf '%s' "$OVERLAY_SHOW" > "$WORK/text/show.txt"
  printf '%s' "$OVERLAY_HANDLES" > "$WORK/text/handles.txt"
  printf '%s' "● LIVE" > "$WORK/text/live.txt"
fi

# caption_file KEY TITLE: writes the caption for one story (the video title
# without the channel suffix, shortened at a word boundary to fit one line).
caption_file() {
  local t="$2" f="$WORK/text/$1.txt"
  t="$(printf '%s' "$t" | sed -E 's/ *\| *ConferenceHype *$//; s/[[:space:]]+/ /g; s/^ //; s/ $//')"
  if [ "${#t}" -gt 76 ]; then t="${t:0:76}"; t="${t% *}…"; fi
  printf '%s' "$t" > "$f"; echo "$f"
}

# One encoding for every file: 1280x720 30fps H.264 (2 s GOP, as YouTube and
# X require), AAC 48 kHz stereo. CAPTION (a text file) turns on the broadcast
# frame when OVERLAY_SHOW is set.
CAPTION=""
normalize() {
  local in="$1" out="$2"; shift 2
  local extra_in=() audio_map=(-map 0:a:0) video=()
  if ! ffprobe -v error -select_streams a -show_entries stream=index -of csv=p=0 "$in" | grep -q .; then
    # Silent source: add a silent track so every file has the same streams.
    extra_in=(-f lavfi -i anullsrc=r=48000:cl=stereo)
    audio_map=(-map 1:a:0 -shortest)
  fi
  if [ -n "$OVERLAY_SHOW" ] && [ -n "$CAPTION" ]; then
    local fb="fontfile='$FONT_BOLD'" fr="fontfile='$FONT_REG'"
    video=(-filter_complex "[0:v:0]scale=1056:594:force_original_aspect_ratio=decrease,pad=1056:594:(ow-iw)/2:(oh-ih)/2:color=black,fps=30,setsar=1[pic];color=c=0x0b111a:s=1280x720:r=30[bg];[bg][pic]overlay=112:44:shortest=1,drawbox=x=0:y=0:w=1280:h=5:color=0xE63946:t=fill,drawbox=x=0:y=715:w=1280:h=5:color=0x2EC4B6:t=fill,drawtext=$fb:expansion=none:textfile='$WORK/text/show.txt':x=24:y=12:fontsize=22:fontcolor=white,drawtext=$fb:expansion=none:textfile='$WORK/text/live.txt':x=w-tw-24:y=12:fontsize=22:fontcolor=0xFF4D4D,drawtext=$fb:expansion=none:textfile='$CAPTION':x=(w-tw)/2:y=651:fontsize=23:fontcolor=0xFFC94D,drawtext=$fr:expansion=none:textfile='$WORK/text/handles.txt':x=(w-tw)/2:y=687:fontsize=18:fontcolor=0xC8CDD6,format=yuv420p[vout]" -map "[vout]")
  else
    video=(-map 0:v:0 -vf "scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2:color=black,fps=30,format=yuv420p,setsar=1")
  fi
  ffmpeg -hide_banner -loglevel error -nostdin -y "$@" -i "$in" "${extra_in[@]}" \
    "${video[@]}" "${audio_map[@]}" \
    -af "aresample=48000:async=1,aformat=channel_layouts=stereo" \
    -c:v libx264 -preset veryfast -profile:v high -level 4.1 -b:v 3000k -maxrate 3500k -bufsize 7000k \
    -g 60 -keyint_min 60 -sc_threshold 0 \
    -c:a aac -b:a 160k -ar 48000 -ac 2 \
    -movflags +faststart -video_track_timescale 15360 "$out"
}

# make_card OUT SECONDS HEADLINE [WAV]: a branded slate (show name, subscribe
# and follow lines), with the host's voice when WAV is given, else silence.
make_card() {
  local out="$1" secs="$2" headline="$3" wav="${4:-}" raw="$WORK/cards/$(basename "$1" .mp4)-raw.mp4" show="${OVERLAY_SHOW:-ConferenceHype}"
  printf '%s' "$show" > "$WORK/cards/show.txt"
  printf '%s' "Subscribe to ConferenceHype on YouTube" > "$WORK/cards/l1.txt"
  printf '%s' "Follow @ConferenceHype on X  |  conferencehype.com" > "$WORK/cards/l2.txt"
  local audio=(-f lavfi -i "anullsrc=r=48000:cl=stereo") dur=(-t "$secs")
  if [ -n "$wav" ] && [ -s "$wav" ]; then audio=(-i "$wav"); dur=(-shortest); fi
  ffmpeg -hide_banner -loglevel error -nostdin -y -f lavfi -i "color=c=0x101826:s=1280x720:r=30:d=$secs" "${audio[@]}" \
    -vf "drawtext=fontfile='$FONT_BOLD':expansion=none:textfile='$WORK/cards/show.txt':x=(w-tw)/2:y=250:fontsize=38:fontcolor=white,drawtext=fontfile='$FONT_BOLD':expansion=none:textfile='$WORK/cards/l1.txt':x=(w-tw)/2:y=350:fontsize=34:fontcolor=0xFFC94D,drawtext=fontfile='$FONT_REG':expansion=none:textfile='$WORK/cards/l2.txt':x=(w-tw)/2:y=410:fontsize=28:fontcolor=0xC8CDD6" \
    "${dur[@]}" -c:v libx264 -preset veryfast -pix_fmt yuv420p -c:a aac -ar 48000 -ac 2 "$raw"
  CAPTION="$(caption_file "card-$(basename "$1" .mp4)" "$headline")"
  normalize "$raw" "$out"
  rm -f "$raw"
}

# Host voice (Kokoro): one introduction per block, then a subscribe reminder.
# HOST_ROTATION "voice:Name,voice:Name,..." (operator, 2026-12-18: male voices
# with gravitas and authority, rotating) picks a different host each block,
# from the block's start time (BLOCK_START, unix seconds).
if [ -z "${HOST_VOICE:-}" ] && [ -n "${HOST_ROTATION:-}" ]; then
  IFS=',' read -ra HOSTS <<< "$HOST_ROTATION"
  HOST_INDEX=$(( (${BLOCK_START:-$(date +%s)} / BLOCK_SECONDS) % ${#HOSTS[@]} ))
  HOST_VOICE="${HOSTS[$HOST_INDEX]%%:*}"; HOST_NAME="${HOSTS[$HOST_INDEX]#*:}"
  echo "Host this block: $HOST_NAME ($HOST_VOICE)"
fi
HOST_NAME="${HOST_NAME:-Marisol}"
HOST_SPEED="${HOST_SPEED:-1.0}"
SHOW_SPOKEN="${SHOW_SPOKEN:-${OVERLAY_SHOW:-the ConferenceHype marathon broadcast}}"
DEFAULT_INTRO="Hi, I'm $HOST_NAME, your host on ConferenceHype. You're watching $SHOW_SPOKEN, running back to back. The caption at the bottom of the screen shows the story on air. If you learn something new, please subscribe to ConferenceHype on YouTube and follow us on X. Let's get started."
DEFAULT_BUMPER="You're watching $SHOW_SPOKEN. If you're learning something new, subscribe to ConferenceHype on YouTube and follow us on X. More recaps are next."
HOST_INTRO="${HOST_INTRO:-$DEFAULT_INTRO}"
HOST_BUMPER="${HOST_BUMPER:-$DEFAULT_BUMPER}"
BUMPER_EVERY="${BUMPER_EVERY:-1800}"
INTRO_MP4=""; BUMPER_MP4=""; BUMPER_DUR=0
if [ -n "${HOST_VOICE:-}" ] && [ -z "${MAX_ITEMS:-}" ]; then
  if python3 scripts/ash-marathon/host-voice.py --voice "$HOST_VOICE" --speed "$HOST_SPEED" --text "$HOST_INTRO" --out "$WORK/cards/intro.wav" \
     && python3 scripts/ash-marathon/host-voice.py --voice "$HOST_VOICE" --speed "$HOST_SPEED" --text "$HOST_BUMPER" --out "$WORK/cards/bumper.wav"; then
    make_card "$WORK/norm/000-intro.mp4" 60 "Welcome: your host is $HOST_NAME" "$WORK/cards/intro.wav" && INTRO_MP4="$WORK/norm/000-intro.mp4"
    make_card "$WORK/norm/000-bumper.mp4" 30 "Subscribe to ConferenceHype for more recaps" "$WORK/cards/bumper.wav" && BUMPER_MP4="$WORK/norm/000-bumper.mp4"
    [ -n "$BUMPER_MP4" ] && BUMPER_DUR="$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$BUMPER_MP4" | cut -d. -f1)"
  else
    echo "::warning::Host voice (Kokoro) unavailable; airing without the spoken intro and reminders."
  fi
fi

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
SINCE_BUMPER=0    # seconds aired since the last subscribe reminder

# The host introduces the show once, at the top of the block.
if [ -n "$INTRO_MP4" ]; then
  DUR="$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$INTRO_MP4" | cut -d. -f1)"
  TOTAL=$((TOTAL + DUR))
  echo "file '$(realpath "$INTRO_MP4")'" >> "$WORK/concat.txt"
  printf '%s\t%s\t%s\t%s\n' "I" "intro" "$DUR" "Host introduction ($HOST_NAME)" >> "$WORK/lineup.tsv"
fi

# maybe_bumper: a subscribe reminder after about BUMPER_EVERY seconds of stories.
maybe_bumper() {
  [ -n "$BUMPER_MP4" ] || return 0
  [ "$SINCE_BUMPER" -ge "$BUMPER_EVERY" ] || return 0
  [ $((TOTAL + BUMPER_DUR)) -le "$BLOCK_SECONDS" ] || return 0
  TOTAL=$((TOTAL + BUMPER_DUR)); SINCE_BUMPER=0
  echo "file '$(realpath "$BUMPER_MP4")'" >> "$WORK/concat.txt"
  printf '%s\t%s\t%s\t%s\n' "B" "bumper" "$BUMPER_DUR" "Subscribe reminder ($HOST_NAME)" >> "$WORK/lineup.tsv"
}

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
  CAPTION="$(caption_file "v-$VIDEO_ID" "$TITLE")"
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
  SINCE_BUMPER=$((SINCE_BUMPER + DUR)); maybe_bumper
}

# LEAD_CONCAT (optional): a narrated program's concat list (ash-marathon-program.sh)
# aired before the videos. Its segments are normalized like the videos so the
# whole list streams with -c copy.
if [ -n "${LEAD_CONCAT:-}" ] && [ -s "${LEAD_CONCAT}" ]; then
  mkdir -p "$WORK/lead"; N=0; Q="'"
  while IFS= read -r LINE; do
    IN="${LINE#file $Q}"; IN="${IN%$Q}"; N=$((N + 1))
    OUT="$WORK/lead/$(printf '%03d' "$N").mp4"
    CAPTION="$(caption_file "lead-$N" "Narrated program")"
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
      [ "$VIDEO_ID" = "program" ] || [ "$VIDEO_ID" = "intro" ] && continue
      [ $((BLOCK_SECONDS - TOTAL)) -le 300 ] && break
      [ $((TOTAL + DUR)) -gt "$BLOCK_SECONDS" ] && continue
      echo "$LINE" >> "$WORK/concat.txt"; TOTAL=$((TOTAL + DUR)); REPLAYED=1
      printf '%s\t%s\t%s\t%s\n' "R$ORDER" "$VIDEO_ID" "$DUR" "$TITLE (replay)" >> "$WORK/lineup.tsv"
    done 3< "$WORK/lineup.first.tsv" 4< "$WORK/concat.first.txt"
  done
fi

# Fill the rest of the 3 hours with a branded slate (or FALLBACK_VIDEO when a
# workflow names one) so the stream runs the full block and ends cleanly. The
# old public/rendered/fallback-loop.mp4 (a June test clip listing the persona
# voices) is never used: operator, 2026-12-18.
REMAINING=$((BLOCK_SECONDS - TOTAL))
echo "$TOTAL" > "$WORK/program_seconds"
if [ "${LOOP_LINEUP:-}" != "1" ] && [ "$REMAINING" -gt 5 ] && [ -z "${MAX_ITEMS:-}" ]; then
  if [ -n "${FALLBACK_VIDEO:-}" ] && [ -s "${FALLBACK_VIDEO}" ]; then
    echo "Padding ${REMAINING}s with $FALLBACK_VIDEO"
    CAPTION="$(caption_file pad "More coverage continues shortly")"
    normalize "$FALLBACK_VIDEO" "$WORK/norm/999-pad.mp4" -stream_loop -1 -t "$REMAINING"
  else
    echo "Padding ${REMAINING}s with the branded slate"
    make_card "$WORK/norm/999-pad.mp4" "$REMAINING" "More coverage continues shortly"
  fi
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

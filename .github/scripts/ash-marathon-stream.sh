#!/usr/bin/env bash
# Streams a prepared ASH marathon day (concat list from ash-marathon-prepare.sh)
# in real time to YouTube and X at once, with no re-encode.
#
# Usage: ash-marathon-stream.sh CONCAT_LIST
# Env:   YOUTUBE_RTMP_TARGET, X_RTMP_TARGET   full rtmp(s)://host/app/key URLs;
#                                             either may be empty (skipped)
#        STREAM_END_EPOCH  hard stop (unix seconds): the block's end, so a late
#                          start never runs into the next program's slot
#        BLOCK_SECONDS     length when STREAM_END_EPOCH is unset (default 10800)
#        PROGRAM_SECONDS   length of the concat list when it is shorter than
#                          BLOCK_SECONDS (it loops; resume offsets wrap at it)
#        STREAM_DRY_RUN=1 writes to local files instead (for testing)
#
# Each platform gets its own ffmpeg (stream copy, so it costs almost no CPU)
# in its own reconnect loop: if one platform drops the connection or ffmpeg
# exits early, that platform alone reconnects and resumes the program at the
# elapsed wall-clock offset, while the other keeps streaming. Every loop stops
# at STREAM_END_EPOCH. The script fails only if every platform gave up.
set -uo pipefail

LIST="$1"
BLOCK_SECONDS="${BLOCK_SECONDS:-10800}"
YT="${YOUTUBE_RTMP_TARGET:-}"
XT="${X_RTMP_TARGET:-}"

if [ "${STREAM_DRY_RUN:-}" = "1" ]; then
  OUTDIR="${STREAM_DRY_RUN_DIR:-./stream-dry-run}"; mkdir -p "$OUTDIR"
  YT="$OUTDIR/youtube.flv"; XT="$OUTDIR/x.flv"
fi
if [ -z "$YT" ] && [ -z "$XT" ]; then echo "::error::No stream target configured."; exit 1; fi
echo "Streaming to: $([ -n "$YT" ] && echo YouTube) $([ -n "$XT" ] && echo X)"

START=$(date +%s)
END="${STREAM_END_EPOCH:-$(( START + BLOCK_SECONDS ))}"
# The program (padded to BLOCK_SECONDS) loops if a block outlasts it.
CYCLE="${PROGRAM_SECONDS:-$BLOCK_SECONDS}"; [ "$CYCLE" -gt 0 ] 2>/dev/null || CYCLE="$BLOCK_SECONDS"

stream_to() {
  local NAME="$1" TARGET="$2" ATTEMPT=0 ELAPSED LEFT OFFSET CODE
  while :; do
    ELAPSED=$(( $(date +%s) - START ))
    LEFT=$(( END - $(date +%s) ))
    if [ "$LEFT" -le 5 ]; then echo "$NAME: block complete after ${ELAPSED}s."; return 0; fi
    ATTEMPT=$((ATTEMPT + 1))
    local SEEK=()
    OFFSET=$(( ELAPSED % CYCLE ))
    [ "$OFFSET" -gt 0 ] && SEEK=(-ss "$OFFSET")
    echo "$NAME: ffmpeg run $ATTEMPT, program offset ${OFFSET}s, ${LEFT}s left"
    ffmpeg -hide_banner -loglevel warning -stats_period 300 -nostdin \
      -re -stream_loop -1 -f concat -safe 0 "${SEEK[@]}" -i "$LIST" \
      -t "$LEFT" -map 0:v:0 -map 0:a:0 -c copy -tag:v 7 -tag:a 10 \
      -f flv -flvflags no_duration_filesize "$TARGET" 2>&1 | sed -u "s/^/$NAME: /"
    CODE=${PIPESTATUS[0]}
    ELAPSED=$(( $(date +%s) - START ))
    if [ "$CODE" -eq 0 ] && [ $(( END - $(date +%s) )) -le 30 ]; then echo "$NAME: block complete after ${ELAPSED}s."; return 0; fi
    if [ "$ATTEMPT" -ge 60 ]; then echo "::error::$NAME: ffmpeg failed $ATTEMPT times; giving up at ${ELAPSED}s."; return 1; fi
    echo "::warning::$NAME: ffmpeg exited with $CODE at ${ELAPSED}s; reconnecting in 5s"
    sleep 5
  done
}

PIDS=()
[ -n "$YT" ] && { stream_to YouTube "$YT" & PIDS+=($!); }
[ -n "$XT" ] && { stream_to X "$XT" & PIDS+=($!); }
OK=0
for P in "${PIDS[@]}"; do wait "$P" && OK=$((OK + 1)); done
[ "$OK" -gt 0 ] || exit 1

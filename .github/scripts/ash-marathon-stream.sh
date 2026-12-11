#!/usr/bin/env bash
# Streams a prepared ASH marathon day (concat list from ash-marathon-prepare.sh)
# in real time to YouTube and X at once, with one ffmpeg and no re-encode.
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
# If ffmpeg exits early (network drop, ingest restart), it reconnects and
# resumes the program at the elapsed wall-clock offset, and it always stops
# at STREAM_END_EPOCH. The tee muxer's onfail=ignore keeps one platform streaming
# if the other refuses or drops the connection.
set -uo pipefail

LIST="$1"
BLOCK_SECONDS="${BLOCK_SECONDS:-10800}"
YT="${YOUTUBE_RTMP_TARGET:-}"
XT="${X_RTMP_TARGET:-}"

if [ "${STREAM_DRY_RUN:-}" = "1" ]; then
  OUTDIR="${STREAM_DRY_RUN_DIR:-./stream-dry-run}"; mkdir -p "$OUTDIR"
  YT="$OUTDIR/youtube.flv"; XT="$OUTDIR/x.flv"
fi

SLAVES=()
[ -n "$YT" ] && SLAVES+=("[f=flv:flvflags=no_duration_filesize:onfail=ignore]$YT")
[ -n "$XT" ] && SLAVES+=("[f=flv:flvflags=no_duration_filesize:onfail=ignore]$XT")
if [ "${#SLAVES[@]}" -eq 0 ]; then echo "::error::No stream target configured."; exit 1; fi
TEE="$(IFS='|'; echo "${SLAVES[*]}")"
echo "Streaming to ${#SLAVES[@]} target(s): $([ -n "$YT" ] && echo YouTube) $([ -n "$XT" ] && echo X)"

START=$(date +%s)
END="${STREAM_END_EPOCH:-$(( START + BLOCK_SECONDS ))}"
ATTEMPT=0
while :; do
  ELAPSED=$(( $(date +%s) - START ))
  LEFT=$(( END - $(date +%s) ))
  if [ "$LEFT" -le 5 ]; then echo "Block complete after ${ELAPSED}s."; break; fi
  ATTEMPT=$((ATTEMPT + 1))
  SEEK=()
  # The program (padded to BLOCK_SECONDS) loops if a block outlasts it.
  CYCLE="${PROGRAM_SECONDS:-$BLOCK_SECONDS}"; [ "$CYCLE" -gt 0 ] 2>/dev/null || CYCLE="$BLOCK_SECONDS"
  OFFSET=$(( ELAPSED % CYCLE ))
  [ "$OFFSET" -gt 0 ] && SEEK=(-ss "$OFFSET")
  echo "ffmpeg run $ATTEMPT: program offset ${OFFSET}s, ${LEFT}s left"
  ffmpeg -hide_banner -loglevel warning -stats_period 60 -nostdin \
    -re -stream_loop -1 -f concat -safe 0 "${SEEK[@]}" -i "$LIST" \
    -t "$LEFT" -map 0:v:0 -map 0:a:0 -c copy -tag:v 7 -tag:a 10 \
    -f tee -use_fifo 1 "$TEE"
  CODE=$?
  ELAPSED=$(( $(date +%s) - START ))
  if [ "$CODE" -eq 0 ] && [ $(( END - $(date +%s) )) -le 30 ]; then echo "Block complete after ${ELAPSED}s."; break; fi
  if [ "$ATTEMPT" -ge 30 ]; then echo "::error::ffmpeg failed $ATTEMPT times; giving up at ${ELAPSED}s."; exit 1; fi
  echo "::warning::ffmpeg exited with $CODE at ${ELAPSED}s; reconnecting in 5s"
  sleep 5
done

# Hematology marathon broadcast (ASH meeting, Dec 12-15, 2026)

Public name on YouTube: "Hematology Marathon Broadcast Day N | ConferenceHype".

Three continuous hours of ConferenceHype videos, back to back, live on the
ConferenceHype YouTube channel and X, every day of the ASH meeting.

| Piece | File |
|---|---|
| Ordered playlist (source of truth) | `content/broadcasts/ash-2026-marathon/playlist.json` |
| Builds the playlist from the channel | `.github/workflows/ash-marathon-playlist.yml` → `scripts/ash-marathon/build-playlist.ts` |
| Streams each day | `.github/workflows/ash-marathon-broadcast.yml` |
| Download + normalize | `.github/scripts/ash-marathon-prepare.sh` |
| ffmpeg stream to YouTube + X | `.github/scripts/ash-marathon-stream.sh` |
| YouTube live broadcast setup | `scripts/ash-marathon/youtube-live.ts` |
| Ordering tests | `npx tsx scripts/ash-marathon/verify-playlist.ts` |

## Schedule

- Air time: **14:00-17:00 UTC (9 AM-12 PM US Eastern)** on Dec 12, 13, 14, 15.
- Cron fires six times each morning (11:40-13:40 UTC) because GitHub delays
  or drops scheduled runs in this repo. The first run that gets through
  prepares the videos, waits for 14:00, and streams. The rest find today's
  YouTube broadcast already live or complete and stop.
- If every run is late, the first one goes on air as soon as it is ready and
  still plays the full 3 hours.

To change the air time: dispatch the playlist workflow with `overwrite` and a
new `air_start_utc`, then move the cron entries in the broadcast workflow to
about 2h20m-20m before it.

## Playlist order

All public, processed, English (or unlabelled) uploads on the channel, minus
Shorts (< 1 min), anything over 3 hours, and live/upcoming items. Private
review uploads and localized dubs are never aired.

1. ASH coverage (title mentions ASH), newest first
2. Other hematology (leukemia, lymphoma, myeloma, CAR-T, transplant, ...), newest first
3. Everything else, newest first

Each day takes whole videos from the top of that list until 3 hours are full;
a video that does not fit waits for the next day, and no video airs twice
until every video has aired. Time left over is filled with
`public/rendered/fallback-loop.mp4`.

**To reorder or swap videos**, edit the day's `items` in `playlist.json` on
GitHub (keep total `duration_seconds` ≤ 10800). The broadcast reads the
committed file each morning.

## One-time setup (before Dec 12)

1. **Live streaming enabled** on the YouTube channel (Studio → Go live). A
   channel that has never streamed needs up to 24 hours for activation.
2. **YouTube**: nothing else; the existing `YOUTUBE_OAUTH_*` secrets have the
   `youtube` scope, and the workflow creates a reusable stream plus a public,
   auto-start/auto-stop broadcast each day. Optional secret
   `YOUTUBE_STREAM_KEY` reuses a stream key from Studio instead.
3. **X**: in X Media Studio → Producer → Sources, create an RTMP source and
   add repository secrets `X_RTMP_URL` (e.g. `rtmps://….pscp.tv:443/x`) and
   `X_STREAM_KEY`. Depending on the account, X may need a broadcast created
   for that source in Producer, or a "Go live" click once the preview appears
   at 14:00 UTC. Without these secrets the stream goes to YouTube only.
4. **Build the playlist**: Actions → *Hematology marathon broadcast playlist* → Run
   workflow. It commits `playlist.json`; review the lineup in the run summary.
5. **Dry run**: Actions → *Hematology marathon broadcast* → Run workflow with
   `dry_run` checked. It downloads and normalizes the first two videos of Day 1
   and streams 60 seconds to a local file. Nothing goes public.
6. If the dry run's download fails with *"Sign in to confirm you're not a
   bot"*, YouTube is blocking the GitHub runner. Export cookies for a YouTube
   account (Netscape `cookies.txt` format) and save the file's contents as the
   repository secret `YTDLP_COOKIES`, then repeat the dry run.

## On the day

- Watch link: printed in the run summary and the *Create today's YouTube live
  broadcast* step.
- Missed or broken day: dispatch the broadcast workflow with `start_now`
  (and `force` if a partial broadcast already completed).
- The stream reconnects on its own after a dropped connection and resumes at
  the right point in the program; if X drops, YouTube keeps streaming, and
  the reverse.

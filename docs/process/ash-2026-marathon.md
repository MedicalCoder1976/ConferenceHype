# Hematology marathon broadcast (Dec 11-15, 2026: lead-in day + ASH meeting)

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

Every day from Fri Dec 11 (an extra lead-in day) through Tue Dec 15, in New Orleans time (the meeting is in New
Orleans; US Central, UTC-6 in December):

| New Orleans (CT) | UTC | What | YouTube event |
|---|---|---|---|
| 6:00-9:00 AM | 12:00-15:00 | morning block | "Hematology Marathon Broadcast Day N, Morning \| ConferenceHype" |
| 9:00 AM-12:00 PM | 15:00-18:00 | **free** (separate 3-hour program) | - |
| 12:00-3:00 PM | 18:00-21:00 | afternoon block | "... Day N, Afternoon \| ConferenceHype" |
| 3:00-6:00 PM | 21:00-00:00 (+1) | **free** (separate 3-hour program) | - |
| 6:00-9:00 PM | 00:00-03:00 (+1) | evening-1 | "... Day N, Evening \| ConferenceHype" (one 6-hour event) |
| 9:00 PM-12:00 AM | 03:00-06:00 (+1) | evening-2 | same evening event |

- Each block plays the day's lineup from the top (about 3 hours, padded to
  exactly 3 hours), so the evening event plays it twice. Every run stops at
  its block's end, so the free slots stay free even if a run starts late.
- The evening is two runs because GitHub stops a job at 6 hours. Its YouTube
  event has auto-stop off so the hand-over at 9 PM does not end it; evening-2
  ends it at midnight.
- Cron (UTC), each every 20 minutes from 2 h to 20 min before its block:
  morning `*/20 10,11 11-15 12 *`, afternoon `*/20 16,17 11-15 12 *`,
  evening-1 `*/20 22,23 11-15 12 *`, evening-2 `*/20 1,2 12-16 12 *`.
  GitHub delays or drops scheduled runs in this repo, so there are six
  firings per block. Firings of one block run one at a time, and a run that
  starts after its block has ended does nothing.
- A run that is late goes on air as soon as its videos are ready.
- Each run downloads the day's videos again (four times a day).
- To change the times, edit `BLOCKS` in `scripts/ash-marathon/blocks.ts` and
  the matching cron strings in `ash-marathon-broadcast.yml` (the workflow's
  *Resolve block* step maps each cron string to its block).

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

## One-time setup (before the first block, Fri Dec 11 6 AM CT)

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
   when a block starts. Without these secrets the stream goes to YouTube only.
4. **Build the playlist**: Actions → *Hematology marathon broadcast playlist* → Run
   workflow. It commits `playlist.json`; review the lineup in the run summary.
5. **Dry run**: Actions → *Hematology marathon broadcast* → Run workflow with
   `dry_run` checked (any block). It downloads and normalizes the first two videos of Day 1
   and streams 60 seconds to a local file. Nothing goes public.
6. **Where the videos come from.** YouTube blocks downloads from GitHub's
   runners (the Dec 11 dry run got HTTP 429/403 on every request). So each
   run first collects the channel's original Story renders from this repo's
   own Actions artifacts (`meeting-watch-narration-review`, kept 14 days) and
   matches them to their YouTube ids via Supabase
   (`.github/scripts/ash-marathon-local-videos.sh`). Only videos not found
   there are downloaded from YouTube; after 3 failures in a row it stops
   trying, and any gap is filled with other local originals (ones not
   scheduled on other days first), then the fallback loop. Older videos
   (hour-long broadcasts, journal clubs) exist only on YouTube, so days whose
   lineups are mostly older content need the cookies below to air as listed.
   If the dry run's download fails with *"Sign in to confirm you're not a
   bot"* or HTTP 429, YouTube is blocking the GitHub runner. Export cookies for a YouTube
   account (Netscape `cookies.txt` format) and save the file's contents as the
   repository secret `YTDLP_COOKIES`, then repeat the dry run.

## On the day

- Watch links: in each run's summary and its *Set up the block's YouTube
  live event* step.
- A block that failed: dispatch the broadcast workflow with that `block`
  (and `date` in New Orleans time) while it is due; it goes on air at once, in
  the same YouTube event, and stops at the block's end.
- The stream reconnects on its own after a dropped connection; if X drops,
  YouTube keeps streaming, and the reverse.

# ConferenceHype Shorts Engine

Standalone Remotion renderer for ConferenceHype YouTube Shorts: a deterministic
6-slide, 1080x1920 motion-graphics video driven entirely by a validated JSON
file (see `src/types.ts`). It is intentionally decoupled from the main
Next.js app -- its own `package.json`, no shared imports -- so Chromium and
Remotion's toolchain never touch the production app's dependency tree, and
so nothing here can affect the live hourly/journal/Story broadcast pipeline.

This directory only renders a video file. Uploading to YouTube is a separate
step in the main repo (`scripts/upload-short.ts`), which reuses the same
production upload code every other ConferenceHype video goes through instead
of re-implementing the YouTube API here.

## Visual identity

Colors, badge style, and copy hierarchy are copied from the real values in
`lib/broadcast/evidenceDashboard.ts` and `app/api/youtube-thumbnail/route.tsx`
in the main app (see `src/brand.ts`) so a Short looks like it belongs to the
same channel as the long-form broadcasts, not a separate product.

## Requirements

- Node.js 22+ and npm (for the Remotion CLI/renderer)
- Python 3.11+ with `pip install -r scripts/requirements.txt` (edge-tts, numpy, scipy)
- `ffmpeg`/`ffprobe` on PATH (used to measure the synthesized voiceover's exact length)
- On Linux (including GitHub Actions runners), Remotion's headless Chromium
  needs: `libnss3 libatk1.0-0 libatk-bridge2.0-0 libcups2 libdrm2
  libxkbcommon0 libxcomposite1 libxdamage1 libxfixes3 libxrandr2 libgbm1`,
  plus `libasound2t64` on Ubuntu 24.04+ (the package was renamed from
  `libasound2`).

None of this is installed on a machine that doesn't already have Node --
`.github/workflows/youtube-shorts.yml` sets all of it up from scratch on a
GitHub Actions runner, so that's the easiest way to actually render one.

## Running locally

```bash
npm install                                   # once
pip install -r scripts/requirements.txt       # once, in your Python env

python scripts/render_short.py content/2026-12-14-ash-oasis2.json
```

This writes `public/vo_slide1.mp3` through `vo_slide6.mp3` (one clip per
slide, synthesized separately so each slide's on-screen duration can match
its own real spoken length -- see the comment in `src/types.ts`),
`public/sfx.wav`, `output/<slotId>.mp4`, and `output/<slotId>_upload.json`
(the manifest the upload step reads).

To preview slides interactively instead of rendering: `npm run dev` (opens
Remotion Studio against `content/2026-12-14-ash-oasis2.json`'s default props).

## Publishing (manual, from the main repo root)

```bash
UPLOAD_MANIFEST=shorts-engine/output/2026-12-14-ash-oasis2_upload.json \
  npx tsx scripts/upload-short.ts
```

Uploads **private** by default so you can review it in YouTube Studio first.
Add `PUBLISH=true` to go public immediately. Requires the same
`YOUTUBE_OAUTH_CLIENT_ID` / `YOUTUBE_OAUTH_CLIENT_SECRET` /
`YOUTUBE_OAUTH_REFRESH_TOKEN` env vars every other ConferenceHype upload
script already needs.

The YouTube Data API has no field for a Short's "Related video" panel --
after upload, set that manually in YouTube Studio using the
`relatedVideoUrl` from the manifest.

## Or: run it from GitHub Actions instead

`.github/workflows/youtube-shorts.yml` is `workflow_dispatch`-only (no
`schedule:` trigger -- nothing posts on its own). From the Actions tab, run
"YouTube Shorts (manual)", pick a content file, and it renders + uploads
(private by default) using the repo's existing YouTube OAuth secrets. Use
this for a specific hand-authored content file, e.g. when testing a change
to the template itself.

## Automated daily pipeline

`scripts/generate-daily-shorts.ts` (in the main repo, not here, since it
needs `lib/db.ts` and the LLM) runs on `.github/workflows/youtube-shorts-daily.yml`'s
own schedule (roughly 3x/day, UTC 02:40/10:40/18:40) and does the selection
+ drafting work by itself:

1. Pools candidates from **two** source pools, because production currently
   has two different places real aired content lives: `broadcast_writeouts`
   (every hourly/journal broadcast writes here; `status: "queued"`, has a
   YouTube video id, within the last 30 hours, falling back to any age if
   nothing's fresh) and, for the ongoing conference marathon specifically,
   `grok/programs/<date>/<program>/*.json` cross-linked to its real aired
   video via `grok/x-posts/<date>/<program>.json` of the same block name
   (confirmed 2026-12-18: `broadcast_writeouts` had just 1 delivered row
   with zero eligible cards in its most recent 100 -- the marathon system
   doesn't write into that table the way the standard hourly pipeline
   does). Both pools skip anything already turned into a Short before
   (tracked in `content/_used-sources.json`, a plain committed ledger -- no
   database schema change needed for this).
2. Scores the unused candidates with a cheap, deterministic heuristic
   (percentage/number density, comparison language like "versus") -- no LLM
   cost for this step -- and picks `SHORTS_PER_RUN` (env var, **default
   1**), preferring a distinct source broadcast *and* no shared significant
   title word with any other pick in the same run, so Shorts drafted
   together don't all link back to the same video or the same topic.
3. For each pick, calls the same LLM pattern as `lib/generation/llm.ts`
   with a prompt that embeds the exact `ShortProps` shape, a real worked
   example, and the hard rules learned from the first published Short
   (lead with the number, stay within the calibrated word budget, never
   invent a fact not in the source, end with the exact disclaimer
   sentence). The response is validated against a zod schema (duplicated
   from `src/types.ts`, same reasoning as `src/brand.ts`'s color
   duplication) before being accepted -- a draft that fails validation is
   logged and skipped, not forced through, and stays eligible for the next
   run since its source card is only added to the ledger on success. Every
   run also writes `content/_last-run-debug.json` (committed, sanitized --
   never raw provider error text) recording exactly why each attempt
   succeeded or failed, so a failure is diagnosable from git history alone.
4. The workflow commits the accepted JSON files, then renders and uploads
   **one** drafted-but-not-yet-posted Short per run by default -- never a
   batch, even if several are sitting in that day's folder (e.g. from a
   manual catch-up draft) -- pass a higher `max_posts` on a manual
   `workflow_dispatch` run to post more in one go. A successfully-posted
   file is moved into that day's `posted/` subfolder and the move is
   committed, so a later run never re-uploads the same Short as a
   duplicate. **Operator decision (2026-12-18): uploads go public
   immediately** (`PUBLISH: "true"` in the workflow) rather than sitting
   private for review first -- revert that one line to unset in
   `youtube-shorts-daily.yml` to go back to private-for-review. Either way,
   an operator still needs to set each video's "Related video" link
   manually in YouTube Studio, since the API has no field for that.

**Known gap (2026-12-18):** the LLM drafting step is currently blocked by
`llm_request_failed:402` (Payment Required) on the provider account behind
`LLM_API_KEY`/`LLM_BASE_URL` -- a billing issue, not a code bug; candidate
discovery and selection were verified working correctly against real data.
Until that account's billing is resolved, new Shorts can be hand-drafted
the same way the first several were: pick a real candidate (the script's
own diagnostics / `_last-run-debug.json` show what it already selected),
write the `ShortProps` JSON by hand into that day's `content/<date>/`
folder, add its source key to `_used-sources.json`, commit, and the next
workflow run (manual or scheduled) will render and post it like any other.

## Writing a new Short

Add a new JSON file under `content/` matching `src/types.ts`'s `ShortProps`
shape, grounded in material from an already-aired broadcast (e.g. a card
under `grok/programs/<date>/<program>/`) so every claim traces back to a
real source the way every other ConferenceHype format requires -- nothing
here should invent a statistic, a company sponsor, or a trial result that
isn't already in the source material.

Keep each `audio.slideNText` to one or two short spoken sentences that
actually describe what that specific slide shows on screen (slide 2's text
should be the comparison, not a recap of slide 1's hook, etc.) -- the render
pipeline sizes each slide's on-screen time to match its own clip's real
spoken length automatically, so there's no fixed total slide-count budget to
hit. A slide with very short narration still holds for a minimum ~2.2s so
its entrance animation has time to play.

There is a real total-length budget, though, and it's easy to blow past it:
spoken numbers take far longer to say than they look as text ("81.5%" reads
as five spoken words). The channel's first published Short used ~95 words
across all six `slideNText` fields and rendered to **43 seconds** -- per
YouTube Studio's own retention graph, that was too long for a cold-start
Short with no subscriber base: average watch time was ~32% of the video,
and 84% of its views came from YouTube search rather than the Shorts feed,
meaning the algorithm never had a strong enough retention signal to test it
against a colder audience. Trimming the same script to ~63 words (leading
each slide straight with its number instead of any preamble, and keeping
the slide 6 CTA to one short sentence) projects to ~29 seconds. Target
**55-70 words total** across all six fields for something in the high-20s;
re-measure against a real render rather than assuming, since the
0.429-seconds-per-word figure above is calibrated from one video's actual
data, not a guaranteed constant.

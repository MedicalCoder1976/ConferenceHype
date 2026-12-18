# Marathon broadcast rules

Operator, 2026-12-18. A marathon broadcast exists to win subscribers: it runs
around the clock on YouTube and X from the day before a meeting starts through
its last day. These rules apply to every marathon (oncology, hematology,
breast cancer and any new one built from `.github/scripts/ash-marathon-*.sh`).

## On screen (built in `ash-marathon-prepare.sh`)
1. **No persona or voice slides.** The old `public/rendered/fallback-loop.mp4`
   (a June test clip listing Fenrir, Marisol, Rebecca, Jax and the others) is
   never aired. Leftover time is filled with a branded slate: show name,
   "Subscribe to ConferenceHype on YouTube", "Follow @ConferenceHype on X",
   conferencehype.com.
2. **Broadcast frame on every story.** Set `OVERLAY_SHOW` to the show and
   meeting name. Each video is framed with a top bar (show and meeting name,
   LIVE) and a caption strip with the title of the story on air. The caption
   changes with every story, and the subscribe line stays under it.
3. **The host's voice introduces the show once per block, and hosts rotate.**
   Set `HOST_ROTATION` to male voices with gravitas and authority (operator,
   2026-12-18), for example
   `am_onyx:Orion Reed,am_michael:Kai Lennox,bm_daniel:Riley Knox,am_eric:Grant Ivey`
   with `HOST_SPEED` 0.95; each 3-hour block gets the next host. The block opens with the host introducing
   themself and the show, and a short spoken subscribe reminder airs about
   every 30 minutes (`BUMPER_EVERY`). Write meeting names in their spoken
   form in `SHOW_SPOKEN` (ASCO is "Ask-ho"). If Kokoro fails, the block airs
   without them.
4. **Branded thumbnail on every live event** (`marathon-thumbnail.sh`, then
   `youtube-live.ts thumbnail`): LIVE badge, show name, meetings, block time
   and ConferenceHype, so the listing never shows a random stream frame.

## Lineup
5. Recaps and updates only. Drop preview videos once the meeting has started,
   air each title once per block (replays only to fill time), and keep to the
   show's specialty.
6. Every live description lists the lineup and ends with the site, X and
   subscribe links.

## Schedule and platforms
7. Start the day before the first meeting day and run continuously through
   the last day, in 3-hour blocks, to YouTube and X at the same time.
8. X shows the stream only while a Media Studio broadcast on the matching
   source is live. Create it, wait until the preview shows video, then click
   Go Live. A broadcast scheduled for a time before the video arrives fails.
9. After each block starts, check the YouTube watch page is live, that
   conferencehype.com/live shows it, and that X is live when it should be.

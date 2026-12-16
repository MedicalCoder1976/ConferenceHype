// Fixture checks for the Muse review fixes (Dec 13-14 2026): /live channel
// detection, YouTube description links, and the X post gate's helpers.
// Run: npx tsx scripts/verify-muse-fixes.ts
import assert from "node:assert/strict";
import { parseChannelFeed, parseChannelLivePage, pickOnAirBlock } from "@/lib/youtube/channelNow";
import { normalizeYoutubeDescription, YOUTUBE_CHANGE_NOTICE } from "@/lib/youtube/uploadBroadcastVideo";
import { X_PROFILE_URL, youtubeDescriptionFooter } from "@/lib/site/socialLinks";
import { nameTerms, updateNumber, xLength } from "./check-x-posts";

// /live: a stream on air is detected from the channel's /live page...
const livePage = `<link rel="canonical" href="https://www.youtube.com/watch?v=91MTnCAUHKA">
"videoDetails":{"videoId":"91MTnCAUHKA","title":"Hematology Marathon Broadcast #ASH2026 Day 4, Evening | ConferenceHype","isLive":true}`;
assert.deepEqual(parseChannelLivePage(livePage), {
  videoId: "91MTnCAUHKA",
  title: "Hematology Marathon Broadcast #ASH2026 Day 4, Evening | ConferenceHype",
  live: true
});
// ...but a scheduled (not yet live) stream or the plain channel page is not live.
assert.equal(parseChannelLivePage(livePage.replace('"isLive":true', '"isUpcoming":true')), null);
assert.equal(parseChannelLivePage(`<link rel="canonical" href="https://www.youtube.com/channel/UCp9ihETXF_55sQIB-vDLvcA">`), null);
// Otherwise the newest real upload from the feed, never a marathon event entry.
const feed = `<feed>
<entry><yt:videoId>91MTnCAUHKA</yt:videoId><title>Hematology Marathon Broadcast #ASH2026 Day 4, Evening | ConferenceHype</title><published>2026-12-14T22:08:30+00:00</published></entry>
<entry><yt:videoId>ds84qNiMV0E</yt:videoId><title>ASH 2026 LIVE Update 54: Kura&#39;s Ziftomenib Combo</title><published>2026-12-15T01:10:35+00:00</published></entry>
<entry><yt:videoId>2oYqLQKuRVM</yt:videoId><title>ASH 2026 LIVE Update 53</title><published>2026-12-14T23:34:14+00:00</published></entry>
</feed>`;
assert.deepEqual(parseChannelFeed(feed), {
  videoId: "ds84qNiMV0E",
  title: "ASH 2026 LIVE Update 54: Kura's Ziftomenib Combo",
  publishedAt: "2026-12-15T01:10:35+00:00",
  live: false
});

// Every description carries the site/X/subscribe links once, above the change notice.
const description = normalizeYoutubeDescription(normalizeYoutubeDescription("Body."));
assert.equal((description.match(new RegExp(X_PROFILE_URL.replace(/[.]/g, "\\."), "g")) ?? []).length, 1);
assert.ok(description.endsWith(`${youtubeDescriptionFooter().join("\n")}\n\n${YOUTUBE_CHANGE_NOTICE}`));
assert.ok(new TextEncoder().encode(normalizeYoutubeDescription("Long ".repeat(2000))).length <= 5000);
assert.ok(normalizeYoutubeDescription("Long ".repeat(2000)).includes(X_PROFILE_URL), "links survive truncation");

// X gate helpers.
assert.equal(xLength(`${"a".repeat(250)} https://www.youtube.com/watch?v=2oYqLQKuRVM`), 274);
assert.equal(updateNumber("ASH 2026 LIVE Update 53: #ASH26 ..."), "53");
assert.deepEqual(
  [...nameTerms("ASH 2026 LIVE Update 53: Truqap plus Faslodex keeps breast cancer in check longer @AstraZeneca https://youtu.be/2oYqLQKuRVM")],
  ["truqap", "faslodex"]
);
assert.deepEqual([...nameTerms("SUO 2026 Update 3: 4-yr follow-up, 9-10 months, 50mg dose")], [], "measurements are not names");

{
  const block = {
    event_title: "Hematology Marathon Broadcast #ASH2026 Day 5, Evening | ConferenceHype",
    starts_at_utc: "2026-12-16T03:00:00.000Z",
    ends_at_utc: "2026-12-16T06:00:00.000Z",
    youtube_watch_url: "https://www.youtube.com/watch?v=MjfIshNAHb0"
  };
  const onAir = pickOnAirBlock([block], Date.parse("2026-12-16T04:00:00Z"));
  if (onAir?.videoId !== "MjfIshNAHb0" || onAir.title !== "Hematology Marathon Broadcast #ASH2026 Day 5, Evening") {
    throw new Error(`on-air block not picked: ${JSON.stringify(onAir)}`);
  }
  if (pickOnAirBlock([block], Date.parse("2026-12-16T06:00:00Z")) !== null) throw new Error("ended block still on air");
  if (pickOnAirBlock([{ ...block, youtube_watch_url: null }], Date.parse("2026-12-16T04:00:00Z")) !== null) {
    throw new Error("block without a YouTube link picked");
  }
}

console.log("Muse fix checks passed.");

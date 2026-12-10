// Fixture checks for the ASH marathon ordering and day allocation.
// Run: npx tsx scripts/ash-marathon/verify-playlist.ts
import assert from "node:assert/strict";
import { allocateDays, BLOCK_SECONDS, groupFor, orderCatalog, parseIsoDuration, type ChannelVideo } from "./schedule";

const v = (id: string, title: string, minutes: number, publishedAt: string, extra: Partial<ChannelVideo> = {}): ChannelVideo => ({
  videoId: id.padEnd(11, "x"),
  title,
  publishedAt,
  durationSeconds: minutes * 60,
  privacyStatus: "public",
  uploadStatus: "processed",
  liveBroadcastContent: "none",
  ...extra
});

assert.equal(parseIsoDuration("PT1H2M3S"), 3723);
assert.equal(parseIsoDuration("PT45M"), 2700);
assert.equal(parseIsoDuration("P1DT1S"), 86401);
assert.equal(parseIsoDuration("bogus"), 0);
assert.equal(groupFor("ASH 2025: CLL fixed-duration update"), "ash");
assert.equal(groupFor("Myeloma bispecifics roundup"), "hematology");
assert.equal(groupFor("Lung cancer at WCLC"), "general");
assert.equal(groupFor("Washington cardiology news"), "general", "ASH must match as a word only");

const videos = [
  v("gen-new", "ESMO lung roundup", 60, "2026-12-01T00:00:00Z"),
  v("ash-old", "ASH 2025 CLL highlights", 60, "2025-12-10T00:00:00Z"),
  v("heme", "Leukemia journal club", 30, "2026-11-01T00:00:00Z"),
  v("ash-new", "ASH 2026 preview", 60, "2026-12-05T00:00:00Z"),
  v("gen-old", "ASCO breast update", 45, "2026-06-01T00:00:00Z"),
  v("private", "ASH private review", 60, "2026-12-06T00:00:00Z", { privacyStatus: "private" }),
  v("short", "ASH teaser", 0.5, "2026-12-07T00:00:00Z"),
  v("korean", "ASH Korean dub", 60, "2026-12-08T00:00:00Z", { defaultAudioLanguage: "ko" }),
  v("upcoming", "ASH live", 60, "2026-12-09T00:00:00Z", { liveBroadcastContent: "upcoming" }),
  v("toolong", "ASH 4 hour special", 240, "2026-12-09T00:00:00Z"),
  v("ash-new", "duplicate", 60, "2026-12-05T00:00:00Z")
];
const catalog = orderCatalog(videos);
assert.deepEqual(
  catalog.map((c) => c.video_id.replace(/x+$/, "")),
  ["ash-new", "ash-old", "heme", "gen-new", "gen-old"],
  "ASH first, then hematology, then general; newest first; private/short/dub/live/too-long/duplicate excluded"
);

const days = allocateDays(catalog);
assert.equal(days.length, 4);
assert.equal(days[0].air_start_utc, "2026-12-12T14:00:00Z");
// Day 1: ash-new 60 + ash-old 60 + heme 30 = 150, gen-new 60 does not fit, gen-old 45 doesn't fit (195) -> 150
assert.deepEqual(days[0].items.map((i) => i.video_id.replace(/x+$/, "")), ["ash-new", "ash-old", "heme"]);
assert.equal(days[0].program_seconds, 150 * 60);
// Day 2 gets the held videos first, then reruns once the catalog is used up.
assert.deepEqual(days[1].items.slice(0, 2).map((i) => i.video_id.replace(/x+$/, "")), ["gen-new", "gen-old"]);
assert.equal(days[1].includes_reruns, true);
for (const day of days) {
  assert.ok(day.program_seconds <= BLOCK_SECONDS, `${day.label} fits in 3 hours`);
  assert.equal(new Set(day.items.map((i) => i.video_id)).size, day.items.length, `${day.label} has no repeats`);
  day.items.forEach((item, index) => assert.equal(item.order, index + 1));
}

// A large catalog never reruns and never repeats across days.
const big = orderCatalog(Array.from({ length: 40 }, (_, i) => v(`vid${i}`, `Hour ${i}`, 55 + (i % 4) * 5, `2026-0${1 + (i % 9)}-01T00:00:00Z`)));
const bigDays = allocateDays(big);
const aired = bigDays.flatMap((d) => d.items.map((i) => i.video_id));
assert.equal(new Set(aired).size, aired.length, "no video airs twice across the meeting");
assert.ok(bigDays.every((d) => !d.includes_reruns && d.program_seconds > BLOCK_SECONDS - 60 * 60));

console.log("ASH marathon playlist checks passed.");

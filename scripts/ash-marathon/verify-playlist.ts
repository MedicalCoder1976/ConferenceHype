// Fixture checks for the ASH marathon ordering and day allocation.
// Run: npx tsx scripts/ash-marathon/verify-playlist.ts
import assert from "node:assert/strict";
import { blockTimes, BLOCKS, resolveBlock } from "./blocks";
import { hasProgram } from "./programs";
import { HEMATOLOGY_TITLE_REGEX, NON_HEMATOLOGY_TITLE_REGEX } from "./blocks";
import { allocateDays, BLOCK_SECONDS, cleanLineup, groupFor, orderCatalog, parseIsoDuration, type ChannelVideo } from "./schedule";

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
assert.equal(days.length, 5);
assert.equal(days[0].date, "2026-12-11", "Friday Dec 11 is the lead-in Day 1");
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

// Air blocks, New Orleans time (US Central, UTC-6 in December).
const iso = (d: Date | null) => d?.toISOString().replace(".000", "");
const times = Object.fromEntries(BLOCKS.filter((b) => !b.onlyDates).map((b) => { const t = blockTimes(b, "2026-12-12"); return [b.id, [iso(t.start), iso(t.end)]]; }));
assert.deepEqual(times, {
  morning: ["2026-12-12T11:00:00Z", "2026-12-12T15:00:00Z"], // Sat Dec 12 starts at 6 AM Eastern
  "program-1": ["2026-12-12T15:00:00Z", "2026-12-12T18:00:00Z"],
  afternoon: ["2026-12-12T18:00:00Z", "2026-12-12T21:00:00Z"],
  "program-2": ["2026-12-12T21:00:00Z", "2026-12-13T00:00:00Z"],
  "evening-1": ["2026-12-13T00:00:00Z", "2026-12-13T03:00:00Z"],
  "evening-2": ["2026-12-13T03:00:00Z", "2026-12-13T06:00:00Z"]
});
// Each cron firing in the workflow resolves to the right meeting day.
assert.equal(resolveBlock("morning", new Date("2026-12-11T10:00:00Z")).date, "2026-12-11", "Friday 6 AM CT block prepares from 10:00 UTC");
assert.equal(resolveBlock("morning", new Date("2026-12-11T10:00:00Z")).title, "Hematology Marathon Broadcast Day 1, Morning | ConferenceHype");
assert.equal(resolveBlock("morning", new Date("2026-12-12T10:00:00Z")).date, "2026-12-12");
assert.equal(resolveBlock("evening-2", new Date("2026-12-13T01:00:00Z")).date, "2026-12-12", "01:00 UTC Dec 13 is 7 PM Central Dec 12, evening-2's prep");
// Fri Dec 11 goes off air at 10 PM Eastern: no evening-2, and evening-1 ends its event.
assert.equal(resolveBlock("evening-2", new Date("2026-12-12T02:00:00Z")).go, false, "no Friday evening-2");
assert.equal(resolveBlock("evening-1", new Date("2026-12-12T00:30:00Z")).endsEvent, true, "Friday evening event ends at 10 PM Eastern");
assert.equal(resolveBlock("evening-1", new Date("2026-12-13T00:30:00Z")).endsEvent, false, "Saturday's evening event spans both runs");
assert.equal(resolveBlock("evening-2", new Date("2026-12-16T02:40:00Z")).date, "2026-12-15");
assert.equal(resolveBlock("evening-2", new Date("2026-12-16T02:40:00Z")).title, "Hematology Marathon Broadcast #ASH2026 Day 5, Evening | ConferenceHype");
assert.equal(resolveBlock("evening-1", new Date("2026-12-14T22:00:00Z")).title, resolveBlock("evening-2", new Date("2026-12-15T01:00:00Z")).title, "both evening runs share one event");
// A queued duplicate that starts after its block ended does nothing.
assert.equal(resolveBlock("morning", new Date("2026-12-12T15:01:00Z")).go, false);
// Narrated programs: Friday has none, so its 9-12 and 3-6 slots stay free and
// the morning/afternoon events end at 9 AM / 3 PM.
assert.equal(resolveBlock("program-1", new Date("2026-12-11T14:00:00Z")).go, false, "no Friday program");
assert.equal(resolveBlock("morning", new Date("2026-12-11T10:00:00Z")).endsEvent, true, "Friday morning event ends at 9 AM");
assert.equal(blockTimes(BLOCKS.find((b) => b.id === "program-1")!, "2026-12-12").start.toISOString(), "2026-12-12T15:00:00.000Z");
assert.equal(blockTimes(BLOCKS.find((b) => b.id === "program-2")!, "2026-12-12").start.toISOString(), "2026-12-12T21:00:00.000Z");
if (hasProgram("2026-12-12", "program-1")) {
  assert.equal(resolveBlock("program-1", new Date("2026-12-12T13:00:00Z")).date, "2026-12-12");
  assert.equal(resolveBlock("program-1", new Date("2026-12-12T13:00:00Z")).go, true);
  assert.equal(resolveBlock("program-1", new Date("2026-12-12T13:00:00Z")).title, "Hematology Marathon Broadcast #ASH2026 Day 2, Morning | ConferenceHype", "program-1 continues the morning event");
  assert.equal(resolveBlock("morning", new Date("2026-12-12T10:00:00Z")).endsEvent, false, "Saturday morning event runs on into program-1");
}
assert.equal(resolveBlock("morning", new Date("2026-12-12T14:55:00Z")).go, false, "under 10 min of air left");
assert.equal(resolveBlock("afternoon", new Date("2026-12-12T14:00:00Z")).go, false, "too early to prepare");
assert.equal(resolveBlock("morning", new Date("2026-12-16T09:00:00Z")).go, false, "after the meeting");

// cleanLineup (Muse review, Dec 14): the Day 4 morning listed one CLL journal
// club twice, a SABCS breast-surgery and a CTAD Alzheimer's update, and aired a
// Nov 30 ASH preview with its baked-in date and preview tense.
{
  const item = (id: string, title: string, published_at: string) => ({ video_id: id, title, published_at });
  const day4 = [
    item("a1", "JOURNAL CLUB | Hematologists | Blood: Chronic Lymphocytic Leukemia - New Hematology Research", "2026-12-01T00:00:00Z"),
    item("a2", "JOURNAL CLUB | Hematologists | Blood: Chronic Lymphocytic Leukemia - New Hematology Research", "2026-12-03T00:00:00Z"),
    item("a3", "SABCS 2026 LIVE Update 23: Breast Surgery Skipped After Roche's Herceptin, Perjeta; Posnoc Misses", "2026-12-10T00:00:00Z"),
    item("a4", "CTAD 2026 Update 1: Biogen Diranersen Tau Data After Phase 2 Miss, Leqembi 5-Year Results", "2026-12-02T00:00:00Z"),
    item("a5", "ASH 2026 Myelofibrosis ABSTRACTS Update 21: Preview", "2026-11-30T15:00:00Z"),
    item("a6", "ASH 2026 LIVE Update 53: Immix's NXC-201 CAR T Clears Disease Markers in 96% With AL Amyloidosis", "2026-12-14T23:34:00Z"),
    item("a6", "ASH 2026 LIVE Update 53: Immix's NXC-201 CAR T Clears Disease Markers in 96% With AL Amyloidosis", "2026-12-14T23:34:00Z"),
    item("a8", "ConferenceHype: ASH 2025 Highlights - Teclistamab, Epcoritamab & Myeloma Breakthroughs", "2026-11-01T00:00:00Z"),
    item("a7", "Modern Management of Mantle Cell Lymphoma: What the Evidence Actually Supports", "2026-11-20T00:00:00Z")
  ];
  const kept = cleanLineup(day4, { date: "2026-12-14", includeRegex: HEMATOLOGY_TITLE_REGEX, excludeRegex: NON_HEMATOLOGY_TITLE_REGEX }).map((i) => i.video_id);
  assert.deepEqual(kept, ["a1", "a6", "a8", "a7"], "no duplicate titles, no previews, no breast/Alzheimer's items");
  // Before the meeting opens, previews are exactly what should air.
  assert.ok(cleanLineup(day4, { date: "2026-12-11" }).some((i) => i.video_id === "a5"), "previews still air on the lead-in day");
  // Without a hematology filter (Fri Dec 11) other specialties are allowed.
  assert.ok(cleanLineup(day4, { date: "2026-12-11" }).some((i) => i.video_id === "a3"));
}

console.log("Hematology marathon playlist and schedule checks passed.");

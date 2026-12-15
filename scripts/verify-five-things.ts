import assert from "node:assert/strict";
import { filterBroadcastReadySegments } from "@/lib/data";
import { readFileSync } from "node:fs";
import path from "node:path";
import { minimumSubstantiveCards } from "@/lib/media/broadcastQuality";
import { buildMeetingWatchSlots } from "@/lib/rundown/meetingWatchSlots";
import { buildFiveThingsSearchTitle, fiveThingsItemTitles } from "@/lib/story/fiveThingsConfig";
import { fiveThingsPublishInputSchema, parsePreparedFiveThings, preparedFiveThingsSegments } from "@/lib/story/preparedFiveThings";
import { buildFiveThingsDisclaimer } from "@/lib/story/fiveThingsDisclaimer";
import { buildMeetingWatchMetadata } from "@/lib/youtube/meetingWatchMetadata";
import { normalizeYoutubeDescription, normalizeYoutubeTitle, YOUTUBE_CHANGE_NOTICE } from "@/lib/youtube/uploadBroadcastVideo";
import { youtubeDescriptionFooter } from "@/lib/site/socialLinks";
const LINKS = youtubeDescriptionFooter().join("\n");

const paragraph = "A randomized clinical study reports a meaningful result for patient care. The investigators describe the population, intervention, comparator, outcome, safety findings, and follow-up. Clinicians should interpret the effect size alongside eligibility criteria and study limitations before changing practice. The primary source provides the complete methods and results for independent review.";
const writeup = `INTRO:\nThese developments were selected for practicing cardiologists reviewing today's evidence.\n\n${Array.from({ length: 5 }, (_, index) => `${index + 1}. ${["TAVR outcomes", "LDL lowering", "Heart failure therapy", "Atrial fibrillation", "Hypertension guidance"][index]}\nWhat happened: ${paragraph}\nKey evidence: ${paragraph}\nPrimary source URL: https://example.com/source-${index + 1}`).join("\n\n")}`;

const prepared = parsePreparedFiveThings({ specialty: "Cardiology", writeup });
const clinicalWriteup = writeup.replace("Key evidence:", "5-year OS data remain under review.\n1.5 mg was the study dose.\nKey evidence:");
assert.equal(fiveThingsItemTitles(clinicalWriteup).length, 5);
const clinicalPrepared = parsePreparedFiveThings({ specialty: "Cardiology", writeup: clinicalWriteup });
assert.equal(clinicalPrepared.items.length, 5);
assert.match(clinicalPrepared.items[0].script, /5-year OS data remain under review/);
assert.match(clinicalPrepared.items[0].script, /1\.5 mg was the study dose/);
assert.equal(fiveThingsItemTitles("1. First\n2) Second\n3: Third\n4 - Fourth\n5- Fifth").length, 5);
assert.throws(() => parsePreparedFiveThings({ specialty: "Cardiology", writeup: writeup + "\n5. Duplicate heading" }), /exactly five numbered item headings/);
assert.equal(prepared.items.length, 5);
assert.equal(prepared.title, buildFiveThingsSearchTitle("Cardiology", prepared.items.map((item) => item.title)));
assert.match(prepared.title, /^Cardiology: 5 Things to Know Today/);
assert.equal(new Set(prepared.items.map((item) => item.sourceUrl)).size, 5);
const segments = preparedFiveThingsSegments(prepared);
const pollutionSegments = segments.map((segment, index) => index === 4 ? { ...segment, script: `${segment.script} Air pollution prevention is part of lung health.` } : segment);
assert.equal(filterBroadcastReadySegments(pollutionSegments).length, segments.length, "Keep all five sourced items and the tailored disclaimer, including air pollution language.");
assert.equal(filterBroadcastReadySegments([{ ...segments[0], citations: [] }]).length, 0, "Source-less content must still be rejected.");
assert.equal(filterBroadcastReadySegments([{ ...segments[0], script: "We are on air now." }]).length, 0, "Broadcast filler must still be rejected.");
assert.equal(segments.filter((segment) => segment.riskFlags.some((flag) => flag.startsWith("five_things_item:"))).length, 5);
assert.ok(segments.every((segment) => segment.riskFlags.includes("prepared_five_things")));
assert.equal(segments.filter((segment) => segment.riskFlags.includes("prepared_disclaimer")).length, 1);
assert.ok(segments.at(-1)?.riskFlags.includes("prepared_closing"));
assert.ok(segments.at(-1)?.riskFlags.includes("five_things_tailored_disclaimer"));
assert.match(segments.at(-1)?.script ?? "", /CARDIOLOGY DISCLAIMER|Medical & Educational Disclaimer/);
assert.equal(minimumSubstantiveCards("fiveThings15"), 5);

const baseTime = new Date("2026-08-26T11:00:00Z");
const slots = buildMeetingWatchSlots({ segments, baseTime, meetingWatchBroadcastId: "00000000-0000-4000-8000-000000000001", meetingLabel: "5 Things to Know: Cardiology", showSeconds: prepared.durationSeconds });
assert.ok(slots.at(-1)?.segment?.riskFlags.includes("five_things_tailored_disclaimer"), "The tailored disclaimer must be the final audible part of every 5 Things episode.");
const metadata = buildMeetingWatchMetadata({ hourStart: baseTime, slots, title: prepared.title, meetingLabel: "5 Things to Know: Cardiology", specialty: "Cardiology", sourceUrl: prepared.items[0].sourceUrl });
assert.equal(metadata.title, prepared.title);
const customTitle = "Five cardiology updates: TAVR, LDL lowering and heart failure";
assert.equal(fiveThingsPublishInputSchema.safeParse({ specialty: "Cardiology", writeup }).success, false, "Publishing must not silently replace a missing admin title.");
for (const specialty of [undefined, "", "Not a specialty"]) {
  assert.equal(fiveThingsPublishInputSchema.safeParse({ specialty, writeup, title: "ERS Congress 2026" }).success, false, "Publishing requires an explicit valid specialty.");
}
const pulmonology = parsePreparedFiveThings(fiveThingsPublishInputSchema.parse({ specialty: "Pulmonology", writeup, title: "ERS Congress 2026: Five Revolutionary Respiratory Medicine Breakthroughs" }));
assert.equal(pulmonology.title, "ERS Congress 2026: Five Revolutionary Respiratory Medicine Breakthroughs");
assert.match(preparedFiveThingsSegments(pulmonology)[0].script, /five pulmonology developments/);
const meetingHeading = "WCLC 2026 SEOUL Oncology: 5 Things to Know Today";
const headingPrepared = parsePreparedFiveThings(fiveThingsPublishInputSchema.parse({ specialty: "Oncology", writeup, title: meetingHeading }));
const headingMetadata = buildMeetingWatchMetadata({ hourStart: baseTime, slots, title: headingPrepared.title, meetingLabel: "5 Things to Know: Oncology", specialty: "Oncology", sourceUrl: headingPrepared.items[0].sourceUrl });
assert.equal(headingMetadata.title, meetingHeading);
assert.equal(headingMetadata.thumbnailHeadline, meetingHeading);
assert.equal(headingMetadata.thumbnailHook, meetingHeading);
assert.ok(preparedFiveThingsSegments(headingPrepared)[0].riskFlags.includes(`prepared_thumbnail:${meetingHeading}`));
const edited = parsePreparedFiveThings({ specialty: "Cardiology", writeup, title: customTitle });
assert.equal(edited.title, customTitle);
assert.notEqual(edited.sourceHash, prepared.sourceHash);
assert.equal(parsePreparedFiveThings({ specialty: "Cardiology", writeup, title: prepared.title }).sourceHash, prepared.sourceHash);
assert.equal(buildMeetingWatchMetadata({ hourStart: baseTime, slots, title: edited.title, meetingLabel: "5 Things to Know: Cardiology", specialty: "Cardiology", sourceUrl: edited.items[0].sourceUrl }).title, customTitle);
assert.throws(() => parsePreparedFiveThings({ specialty: "Cardiology", writeup, title: " " }));
assert.throws(() => parsePreparedFiveThings({ specialty: "Cardiology", writeup, title: "a".repeat(101) }));
assert.equal(metadata.thumbnailHeadline, prepared.title);
assert.match(metadata.description, /^Cardiology: 5 Things to Know Today\./);
assert.match(metadata.description, /Audience: Physicians; Medical Students; Cardiologists; Advanced Practice Providers \(APPs\)\./);
assert.equal((metadata.description.match(/https:\/\/example\.com\/source-/g) ?? []).length, 5);
assert.match(metadata.description, /CARDIOLOGY DISCLAIMER:/);
assert.match(metadata.description, /not a substitute for professional cardiology consultation/);
const gynecologicDisclaimer = buildFiveThingsDisclaimer("Gynecologic Oncology", ["HPV screening", "Ovarian cancer molecular testing"]);
assert.equal(gynecologicDisclaimer.heading, "GYNECOLOGIC ONCOLOGY DISCLAIMER:");
assert.match(gynecologicDisclaimer.text, /fertility status/);
assert.match(gynecologicDisclaimer.text, /Genomic profiling and molecular testing/);
assert.equal(normalizeYoutubeTitle("Beta-blockers after MI with LVEF >40%"), "Beta-blockers after MI with LVEF greater than 40%");
assert.equal(normalizeYoutubeDescription("LDL-C <55 mg/dL and LVEF >40%"), `LDL-C less than 55 mg/dL and LVEF greater than 40%

${LINKS}

${YOUTUBE_CHANGE_NOTICE}`);
// The change notice is always last, never duplicated on a metadata re-update,
// and survives truncation of an over-long description.
// The site/X/subscribe links sit just above it, also exactly once.
assert.equal(normalizeYoutubeDescription(normalizeYoutubeDescription("Body text.")), `Body text.

${LINKS}

${YOUTUBE_CHANGE_NOTICE}`);
assert.ok(normalizeYoutubeDescription("Evidence 😀 ".repeat(1000)).endsWith(YOUTUBE_CHANGE_NOTICE));
assert.doesNotMatch(normalizeYoutubeDescription(metadata.description.replace("LVEF", "LVEF >40%")), /[<>]/);
assert.ok(new TextEncoder().encode(normalizeYoutubeDescription("Evidence 😀 ".repeat(1000))).length <= 5000);

assert.equal(parsePreparedFiveThings({ specialty: "Cardiology", writeup: writeup.replace("https://example.com/source-5", "https://example.com/source-4") }).items.length, 5);
const noLinks = parsePreparedFiveThings({ specialty: "Cardiology", writeup: writeup.replace(/Primary source URL: https:\/\/example.com\/source-\d/g, "") });
assert.ok(noLinks.items.every((item) => item.sourceUrl === ""));
const noLinkSegments = preparedFiveThingsSegments(noLinks);
assert.ok(noLinkSegments.every((segment) => segment.citations.length === 0));
const noLinkSlots = buildMeetingWatchSlots({ segments: noLinkSegments, baseTime, meetingWatchBroadcastId: "00000000-0000-4000-8000-000000000002", meetingLabel: "5 Things to Know: Cardiology", showSeconds: noLinks.durationSeconds });
const noLinkMetadata = buildMeetingWatchMetadata({ hourStart: baseTime, slots: noLinkSlots, title: noLinks.title, meetingLabel: "5 Things to Know: Cardiology", specialty: "Cardiology", sourceUrl: "" });
assert.doesNotMatch(noLinkMetadata.description, /Primary sources:|undefined|null|https?:/);
const partial = parsePreparedFiveThings({ specialty: "Cardiology", writeup: writeup.replace(/Primary source URL: https:\/\/example.com\/source-[1-4]/g, "") });
assert.deepEqual(partial.items.map((item) => item.sourceUrl), ["", "", "", "", "https://example.com/source-5"]);
const thumbnailSource = readFileSync(path.resolve("app/api/youtube-thumbnail/route.tsx"), "utf8");
assert.match(thumbnailSource, /isFiveThings/);
assert.match(thumbnailSource, /isFiveThings \? suppliedHeadline : truncate/);
assert.match(thumbnailSource, /specialty\.toUpperCase\(\)/);
assert.match(thumbnailSource, /specialty\.length > 28 \? 46 : specialty\.length > 20 \? 56 : 66/);
assert.match(thumbnailSource, /linear-gradient\(135deg, #ffbd45 0%, #ffe58a 100%\)/);
assert.match(thumbnailSource, /color: COLORS\.ink/);
assert.match(thumbnailSource, /0 0 0 6px rgba\(244,72,58,0\.78\)/);
console.log("5 Things to Know verification passed.");

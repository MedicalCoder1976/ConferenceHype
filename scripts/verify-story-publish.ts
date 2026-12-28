import { formatEventDates, resolveSlideEvent, slideEventFlags, slideEventFromFlags } from "@/lib/story/slideEvent";
import assert from "node:assert/strict";
import { parsePreparedStory } from "@/lib/story/preparedStory";
import { readFileSync } from "node:fs";
import path from "node:path";
import { cleanStoryNarrative } from "@/lib/story/storyFormValidation";
import { applySpokenPronunciations } from "@/lib/media/tts";
import { assertCleanNarration } from "@/lib/media/narrationText";
import { applyUpdateLabel, extractPreviousUpdates, formatPreviousUpdatesBlock, identifyMeeting, isMeetingLive, rowMatchesMeeting, STORY_TITLE_LIMIT } from "@/lib/story/meetingUpdateNumbering";
import { buildMeetingWatchMetadata, withoutSeriesBridgeSentences } from "@/lib/youtube/meetingWatchMetadata";
import { ensureMeetingPlaylist, meetingPlaylistTitle, syncMeetingPlaylist } from "@/lib/youtube/meetingPlaylist";
import { defaultRenderPath } from "@/lib/media/localOutputDir";
import os from "node:os";

const storyFixture = {
  title: "Original complete Story title",
  topic: "ESC Congress 2026 trial results",
  sourceUrl: "https://example.com/esc-2026",
  sourceName: "ESC",
  articleTitle: "Original complete Story title",
  authors: "",
  specialty: "Story",
  descriptionOpening: "The findings, limitations, and clinical implications from ESC Congress 2026, explained clearly.",
  thumbnailHeadline: "Original complete Story title",
  narrative: Array.from(
    { length: 430 },
    (_, index) => `Evidence word ${index + 1}${index % 36 === 35 ? "." : ""}`
  ).join(" ")
};

const originalStoryHash = parsePreparedStory(storyFixture).sourceHash;
const pastedResponse = 'Title: ``` Packaging headline ``` Topic: ``` Packaging topic ``` Primary source URL: ``` https://www. biontech. com/int/en/release-2026. html ``` Narrative: ' + storyFixture.narrative;
assert.equal(cleanStoryNarrative(pastedResponse), cleanStoryNarrative(storyFixture.narrative));
assert.deepEqual(parsePreparedStory({ ...storyFixture, narrative: pastedResponse }).cards, parsePreparedStory(storyFixture).cards);
assert.equal(applySpokenPronunciations('Topic: Heart failure improved. Background: 18.5 versus 10.0 months. URL: HTTPS://example.org/trial'), 'Heart failure improved. 18.5 versus 10.0 months.');
assert.equal(cleanStoryNarrative('Results remained at 18.5 months. https://www. biontech. com/news/trial Next steps remain uncertain.'), 'Results remained at 18.5 months. Next steps remain uncertain.');
assert.equal(cleanStoryNarrative('[The trial](https://example.org/trial) reported 44.4% versus 48.8%.'), 'The trial reported 44.4% versus 48.8%.');
assert.throws(() => assertCleanNarration('Topic: an accidental label'), /refusing/);
assert.throws(() => assertCleanNarration('Visit https://example.org'), /refusing/);
assert.doesNotThrow(() => assertCleanNarration('On this topic, more evidence is needed.'));
assert.equal(applySpokenPronunciations('Prior PD-(L)1 immunotherapy.'), 'Prior P D 1 or P D L 1 immunotherapy.');
assert.equal(cleanStoryNarrative('Topic\nEvidence remains preliminary.\nURL\nhttps://example.org'), 'Evidence remains preliminary.');
const retitledStoryHash = parsePreparedStory({
  ...storyFixture,
  title: "Revised complete Story title",
  articleTitle: "Revised complete Story title",
  thumbnailHeadline: "Revised complete Story title"
}).sourceHash;

assert.notEqual(
  originalStoryHash,
  retitledStoryHash,
  "Changing a Story title must create a distinct render fingerprint"
);

// 2026-10-13: Stories on a conference that already has videos are titled
// "<Meeting> <Year> Update <N>: <headline>", N = videos already delivered.
const esmo = identifyMeeting("European Society for Medical Oncology Congress 2026", "ESMO 2026: Moderna melanoma vaccine");
assert.ok(esmo && esmo.displayName === "ESMO 2026");
assert.equal(applyUpdateLabel("Moderna Melanoma Vaccine Takes the Stage", esmo!, 0), "Moderna Melanoma Vaccine Takes the Stage");
assert.equal(applyUpdateLabel("Moderna Melanoma Vaccine Takes the Stage", esmo!, 3), "ESMO 2026 Update 3: Moderna Melanoma Vaccine Takes the Stage");
assert.equal(applyUpdateLabel("ESMO 2026: Moderna Melanoma Vaccine Takes the Stage", esmo!, 3), "ESMO 2026 Update 3: Moderna Melanoma Vaccine Takes the Stage");
assert.equal(applyUpdateLabel("ESMO 2026 Update 3: Already labelled", esmo!, 3), "ESMO 2026 Update 3: Already labelled");
assert.throws(() => applyUpdateLabel("x".repeat(STORY_TITLE_LIMIT - 5), esmo!, 3), /Shorten the headline/);
// 2026-11-23: abstract-release-day Stories use "ABSTRACTS RELEASED Preview <N>", N = delivered videos + 1.
// 2026-11-30: ESMO Asia is its own series, never counted with ESMO Congress.
const esmoAsia = identifyMeeting("ESMO Asia 2026", "Breast Cancer ABSTRACTS: Enhertu");
assert.equal(esmoAsia?.key, "esmoasia");
assert.equal(esmoAsia?.displayName, "ESMO Asia 2026");
assert.equal(rowMatchesMeeting("ESMO 2026 Update 33: Final Review Part 3", esmoAsia!), false);
assert.equal(rowMatchesMeeting("ESMO Asia 2026 Breast Cancer ABSTRACTS Update 1: Enhertu", esmo!), false);
assert.equal(rowMatchesMeeting("ESMO 2026 Update 33: Final Review Part 3", esmo!), true);
assert.equal(identifyMeeting("ESMO Congress 2026")?.key, "esmo");
// 2026-12-08: BMT Tandem Meetings (ASTCT/CIBMTR) are their own yearly series.
const tandem = identifyMeeting("Tandem Meetings 2027", "Tandem Meetings 2027 Preview: CAR-T and GVHD");
assert.equal(tandem?.key, "tandem");
assert.equal(tandem?.displayName, "Tandem Meetings 2027");
assert.equal(identifyMeeting("2027 Transplantation & Cellular Therapy Meetings of ASTCT and CIBMTR")?.key, "tandem");
assert.equal(identifyMeeting("BMT Tandem 2027: ASH-style GVHD data")?.key, "tandem");
assert.equal(identifyMeeting("ASH 2026 GVHD ABSTRACTS Update 22")?.key, "ash");
assert.equal(applyUpdateLabel("Incyte GVHD Data", tandem!, 1), "Tandem Meetings 2027 Update 1: Incyte GVHD Data");
// 2026-12-19: ASCO GI (Gastrointestinal Cancers Symposium) is its own series, never an ASCO update.
const ascoGi = identifyMeeting("ASCO GI 2027", "ASCO GI 2027 Preview: Revolution Medicines' Pancreatic Pill");
assert.equal(ascoGi?.key, "ascogi");
assert.equal(ascoGi?.displayName, "ASCO GI 2027");
assert.equal(identifyMeeting("2027 ASCO Gastrointestinal Cancers Symposium")?.key, "ascogi");
assert.equal(rowMatchesMeeting("ASCO GI 2027 ASCO GI 2027 Preview: Daraxonrasib", identifyMeeting("ASCO 2027")!), false);
assert.equal(identifyMeeting("ASCO 2027")?.key, "asco");
// 2026-12-21: JPM and Biotech Showcase share a week and a city but are separate series.
const jpm = identifyMeeting("JPM 2027", "JPM 2027 Preview: Vertex, Moderna, J&J and GSK");
assert.equal(jpm?.key, "jpm");
assert.equal(jpm?.displayName, "JPM 2027");
assert.equal(identifyMeeting("45th Annual J.P. Morgan Healthcare Conference 2027")?.key, "jpm");
assert.equal(identifyMeeting("High Cholesterol", "J.P. Morgan analyst cuts Merck rating"), null);
const showcase = identifyMeeting("Biotech Showcase 2027", "Biotech Showcase 2027 Preview: Precigen");
assert.equal(showcase?.key, "biotechshowcase");
assert.equal(rowMatchesMeeting("Biotech Showcase 2027 Biotech Showcase 2027 Preview: Precigen", jpm!), false);
assert.equal(rowMatchesMeeting("JPM 2027 JPM 2027 Preview: Vertex", showcase!), false);
assert.equal(isMeetingLive(jpm!, new Date("2027-01-14T20:00:00Z")), true);
assert.equal(isMeetingLive(showcase!, new Date("2027-01-14T20:00:00Z")), false);
// 2026-12-01: NACLC (IASLC/ASCO co-hosted) is its own series, never an ASCO update.
const naclc = identifyMeeting("NACLC 2026", "NACLC 2026 Preview: Verastem's KRAS G12D Pill");
assert.equal(naclc?.key, "naclc");
assert.equal(naclc?.displayName, "NACLC 2026");
assert.equal(identifyMeeting("IASLC/ASCO 2026 North America Conference on Lung Cancer")?.key, "naclc");
const asco = identifyMeeting("ASCO 2026");
assert.equal(asco?.key, "asco");
assert.equal(rowMatchesMeeting("IASLC/ASCO NACLC 2026 Preview: Verastem", asco!), false);
assert.equal(rowMatchesMeeting("ASCO 2026 Update 4: Something", naclc!), false);
assert.equal(applyUpdateLabel("Verastem Lung Update", naclc!, 1), "NACLC 2026 Update 1: Verastem Lung Update");
// 2026-12-03: SUO is its own series; "AUA/SUO guidelines" alone is not the meeting.
const suo = identifyMeeting("SUO 2026", "CG Oncology Bladder Cancer Therapy Cuts Recurrence Risk 68% in Phase 3");
assert.equal(suo?.key, "suo");
assert.equal(suo?.displayName, "SUO 2026");
assert.equal(identifyMeeting("Society of Urologic Oncology 27th Annual Meeting 2026")?.key, "suo");
assert.notEqual(identifyMeeting("AUA/SUO guidelines update")?.key, "suo");
assert.equal(applyUpdateLabel("SUO 2026: Bladder Therapy Cuts Recurrence", suo!, 0), "SUO 2026: Bladder Therapy Cuts Recurrence");
assert.equal(applyUpdateLabel("SUO 2026: Bladder Pill Results", suo!, 1), "SUO 2026 Update 1: Bladder Pill Results");

// 2026-12-06: ESMO IO (London, Immuno-Oncology & Advanced Therapies) is its own series too.
const esmoIo = identifyMeeting("ESMO Immuno-Oncology 2026", "ESMO IO 2026 Preview: Lytix");
assert.equal(esmoIo?.key, "esmoio");
assert.equal(identifyMeeting("ESMO IO 2026")?.key, "esmoio");
assert.equal(rowMatchesMeeting("ESMO 2026 Update 33: Final Review Part 3", esmoIo!), false);
assert.equal(rowMatchesMeeting("ESMO IO 2026 Preview: Lytix Melanoma Injection", esmo!), false);
assert.equal(rowMatchesMeeting("ESMO Immuno-Oncology 2026 Update 1: x", esmo!), false);
assert.equal(identifyMeeting("ESMO 2026", "Moderna Melanoma Vaccine")?.key, "esmo");

const sabcs = identifyMeeting("SABCS 2026", "SABCS 2026 Preview 3");
assert.ok(sabcs && sabcs.displayName === "SABCS 2026");
const abstractsTitle = "SABCS 2026 ABSTRACTS RELEASED Preview 3: SWOG-S1418, HORIZON-Breast07, POSNOC";
assert.equal(applyUpdateLabel("ABSTRACTS RELEASED: SWOG-S1418, HORIZON-Breast07, POSNOC", sabcs!, 2), abstractsTitle);
assert.equal(applyUpdateLabel("ABSTRACTS RELEASED Preview 3: SWOG-S1418, HORIZON-Breast07, POSNOC", sabcs!, 2), abstractsTitle);
assert.equal(applyUpdateLabel(abstractsTitle, sabcs!, 2), abstractsTitle);
assert.equal(applyUpdateLabel("SABCS 2026 ABSTRACTS RELEASED Preview 9: A, B", sabcs!, 0), "SABCS 2026 ABSTRACTS RELEASED Preview 1: A, B");
assert.equal(applyUpdateLabel("Abstracts released: A, B", sabcs!, 4), "SABCS 2026 ABSTRACTS RELEASED Preview 5: A, B");
assert.throws(() => applyUpdateLabel("ABSTRACTS RELEASED: " + "x".repeat(70), sabcs!, 2), /Shorten the headline/);
// 2026-11-25: single-disease Stories use "<Meeting> <Year> <Disease> ABSTRACTS Update <N>".
const ash = identifyMeeting("ASH 2026");
const amlTitle = "ASH 2026 AML ABSTRACTS Update 11: Gilteritinib Beats Midostaurin; Ziftomenib Combo Hits 68% Response";
assert.equal(applyUpdateLabel("AML ABSTRACTS: Gilteritinib Beats Midostaurin; Ziftomenib Combo Hits 68% Response", ash!, 11), amlTitle);
assert.equal(applyUpdateLabel("ASH 2026 AML ABSTRACTS Update 4: Gilteritinib Beats Midostaurin; Ziftomenib Combo Hits 68% Response", ash!, 11), amlTitle);
assert.equal(applyUpdateLabel(amlTitle, ash!, 11), amlTitle);
assert.equal(applyUpdateLabel("Multiple Myeloma ABSTRACTS: A, B", ash!, 12), "ASH 2026 Multiple Myeloma ABSTRACTS Update 12: A, B");
assert.equal(applyUpdateLabel("AML ABSTRACTS: A, B", ash!, 0), "ASH 2026 AML ABSTRACTS: A, B");
assert.equal(applyUpdateLabel("New AML abstracts: A, B", ash!, 3), "ASH 2026 Update 3: New AML abstracts: A, B");
assert.equal(applyUpdateLabel("ABSTRACTS RELEASED: A, B", sabcs!, 4), "SABCS 2026 ABSTRACTS RELEASED Preview 5: A, B");
assert.throws(() => applyUpdateLabel("AML ABSTRACTS: " + "x".repeat(70), ash!, 11), /Shorten the headline/);
// Late-breaking abstract Stories (2026-12-07).
const lbaTitle = "ASH 2026 Late Breaking Abstract Update 36: Roche's Lunsumio Combo Beats Standard";
assert.equal(applyUpdateLabel("Late Breaking Abstract: Roche's Lunsumio Combo Beats Standard", ash!, 36), lbaTitle);
assert.equal(applyUpdateLabel("LATE-BREAKING ABSTRACTS: Roche's Lunsumio Combo Beats Standard", ash!, 36), lbaTitle);
assert.equal(applyUpdateLabel("ASH 2026 Late Breaking Abstract Update 9: Roche's Lunsumio Combo Beats Standard", ash!, 36), lbaTitle);
assert.equal(applyUpdateLabel("Late Breaking Abstract: A", ash!, 0), "ASH 2026 Late Breaking Abstract: A");
assert.equal(applyUpdateLabel("Roche's Late-Breaker Beats Standard", ash!, 36), "ASH 2026 Update 36: Roche's Late-Breaker Beats Standard");
assert.throws(() => applyUpdateLabel("Late Breaking Abstract: " + "x".repeat(70), ash!, 36), /Shorten the headline/);
// Plenary session Stories (2026-12-07).
const plenaryTitle = "ASH 2026 Plenary Session Update 41: Servier's Tibsovo Wins in AML";
assert.equal(applyUpdateLabel("Plenary: Servier's Tibsovo Wins in AML", ash!, 41), plenaryTitle);
assert.equal(applyUpdateLabel("PLENARY PAPERS: Servier's Tibsovo Wins in AML", ash!, 41), plenaryTitle);
assert.equal(applyUpdateLabel("ASH 2026 Plenary Session Update 3: Servier's Tibsovo Wins in AML", ash!, 41), plenaryTitle);
assert.equal(applyUpdateLabel("Plenary Session: A", ash!, 0), "ASH 2026 Plenary Session: A");
assert.equal(applyUpdateLabel("Ivosidenib Plenary Win in AML", ash!, 41), "ASH 2026 Update 41: Ivosidenib Plenary Win in AML");
assert.throws(() => applyUpdateLabel("Plenary: " + "x".repeat(70), ash!, 41), /Shorten the headline/);

// 2026-12-08: videos published while the meeting runs say LIVE after the meeting name.
assert.equal(applyUpdateLabel("Pfizer Drug Wins", sabcs!, 15, true), "SABCS 2026 LIVE Update 15: Pfizer Drug Wins");
assert.equal(applyUpdateLabel("SABCS 2026 Update 15: Pfizer Drug Wins", sabcs!, 15, true), "SABCS 2026 LIVE Update 15: Pfizer Drug Wins");
assert.equal(applyUpdateLabel("Late Breaking Abstract: Roche Wins", ash!, 42, true), "ASH 2026 LIVE Late Breaking Abstract Update 42: Roche Wins");
assert.equal(applyUpdateLabel("Plenary: Servier Wins", ash!, 41, true), "ASH 2026 LIVE Plenary Session Update 41: Servier Wins");
assert.equal(applyUpdateLabel("AML ABSTRACTS: Drug Wins", ash!, 42, true), "ASH 2026 LIVE AML ABSTRACTS Update 42: Drug Wins");
assert.equal(applyUpdateLabel("First Look", sabcs!, 0, true), "SABCS 2026 LIVE: First Look");
assert.equal(applyUpdateLabel("Pfizer Drug Wins", sabcs!, 15, false), "SABCS 2026 Update 15: Pfizer Drug Wins");
// SABCS runs Dec 8-11 in San Antonio (Central time).
assert.equal(isMeetingLive(sabcs!, new Date("2026-12-08T06:00:00Z")), true); // Dec 8, 00:00 CST
assert.equal(isMeetingLive(sabcs!, new Date("2026-12-08T05:59:00Z")), false); // Dec 7, 23:59 CST
assert.equal(isMeetingLive(sabcs!, new Date("2026-12-12T05:59:00Z")), true); // Dec 11, 23:59 CST
assert.equal(isMeetingLive(sabcs!, new Date("2026-12-12T06:00:00Z")), false);
assert.equal(isMeetingLive(ash!, new Date("2026-12-08T16:00:00Z")), false);
assert.equal(isMeetingLive(identifyMeeting("ESMO 2026")!, new Date("2026-10-18T12:00:00Z")), false); // no dates entry
// 2026-11-25: trending news Stories keep "TRENDING: <rest>" with no number and join one yearly series.
const trendingHeadline = "TRENDING: A Pill for Severe Eczema? Kymera's KT-621 Cuts Severity 72%";
const trending = identifyMeeting("Atopic Dermatitis", trendingHeadline, "2026");
assert.equal(trending?.key, "trending");
assert.equal(trending?.displayName, "Trending in Medicine 2026");
assert.equal(applyUpdateLabel(trendingHeadline, trending!, 0), trendingHeadline);
assert.equal(applyUpdateLabel(trendingHeadline, trending!, 7), trendingHeadline);
assert.ok(rowMatchesMeeting("Create a Story: Atopic Dermatitis " + trendingHeadline, trending!));
assert.equal(identifyMeeting("Atopic Dermatitis", "A trending: lowercase headline"), null);
assert.equal(identifyMeeting("ASH 2026", "TRENDING: ASH buzz")?.key, "ash");
assert.throws(() => applyUpdateLabel("TRENDING: " + "x".repeat(95), trending!, 1), /Shorten the headline/);
// 2026-12-26: Year-End Review Stories keep their headline with no number and join one yearly series.
const yearEndHeadline = "Cardiology Year-End Review 2026: Wine Loses Its Halo, a Heart Diagnosis Vanishes, LDL Goals Return";
const yearEnd = identifyMeeting("Cardiology Year-End Review 2026", yearEndHeadline);
assert.equal(yearEnd?.key, "yearend");
assert.equal(yearEnd?.displayName, "Year-End Review 2026");
assert.equal(applyUpdateLabel(yearEndHeadline, yearEnd!, 0), yearEndHeadline);
assert.equal(applyUpdateLabel(yearEndHeadline, yearEnd!, 4), yearEndHeadline);
assert.equal(applyUpdateLabel("Oncology's Big Year", yearEnd!, 4), "Year-End Review 2026: Oncology's Big Year");
assert.ok(rowMatchesMeeting("Create a Story: Cardiology Year-End Review 2026 " + yearEndHeadline, yearEnd!));
assert.equal(identifyMeeting("Oncology Year-End Review 2026", "ASCO and ESMO's Biggest Trials")?.key, "yearend");
// 2026-12-26: the opening slide names the event, its location and its dates.
assert.equal(formatEventDates("2027-01-11", "2027-01-14"), "January 11-14, 2027");
assert.equal(formatEventDates("2026-10-31", "2026-11-03"), "October 31 - November 3, 2026");
assert.equal(formatEventDates("2027-01-13"), "January 13, 2027");
assert.deepEqual(resolveSlideEvent({ topic: "ASCO GI 2027", title: "Gastric" }), { isMeeting: true, name: "ASCO GI 2027", location: "San Francisco", dates: "January 21-23, 2027" });
const bioEvent = { name: "BIO Partnering @ JPM Week", location: "San Francisco", dates: "January 11-15, 2027" };
assert.deepEqual(slideEventFromFlags(["prepared_opening", ...slideEventFlags(bioEvent)]), bioEvent);
assert.deepEqual(resolveSlideEvent({ topic: "Biotech Dealmaking", title: "TRENDING: No JPM Invite?", event: bioEvent }), { isMeeting: false, ...bioEvent });
assert.equal(resolveSlideEvent({ topic: "Cardiology Year-End Review 2026", title: yearEndHeadline }).name, "Cardiology Year-End Review 2026");
assert.deepEqual(slideEventFlags({}), []);
// 2026-12-27: a Story about a published paper names the journal on the opening slide.
const paperSlide = { journal: "Published in Annals of Oncology" };
assert.deepEqual(slideEventFromFlags(slideEventFlags(paperSlide)), paperSlide);
assert.equal(resolveSlideEvent({ topic: "Breast Cancer", title: "TRENDING: Celcuity", event: paperSlide }).journal, paperSlide.journal);
assert.ok(!("journal" in resolveSlideEvent({ topic: "Breast Cancer", title: "TRENDING: Celcuity" })));
assert.equal(identifyMeeting("CHEST 2026 Annual Meeting")?.displayName, "CHEST 2026");
assert.equal(identifyMeeting("A story about chest pain in 2026"), null);
assert.equal(identifyMeeting("CNS 2026", "CNS 2026: Spinal Stimulator Lifts Stroke Arm Strength 32%")?.displayName, "CNS 2026");
assert.equal(identifyMeeting("Congress of Neurological Surgeons Annual Meeting 2026")?.displayName, "CNS 2026");
assert.equal(identifyMeeting("ASCO 2026", "ASCO 2026: Tucatinib shrinks CNS tumors")?.displayName, "ASCO 2026");
assert.equal(identifyMeeting("A drug for CNS lymphoma in 2026"), null);
assert.equal(identifyMeeting("American Heart Association Scientific Sessions 2026")?.displayName, "AHA 2026");
assert.equal(identifyMeeting("Unlisted Regional Society Meeting 2026"), null);
assert.equal(identifyMeeting("NANETS Multidisciplinary NET Medical Symposium 2026")?.displayName, "NANETS 2026");
assert.equal(identifyMeeting("North American Neuroendocrine Tumor Society Symposium 2026")?.key, "nanets");
assert.equal(identifyMeeting("A story about pancreatic NETs in 2026"), null);
assert.equal(identifyMeeting("Neuroscience 2026", "SfN 2026 Update: SIR2501, Tenaclidine")?.displayName, "SfN 2026");
assert.equal(identifyMeeting("Society for Neuroscience annual meeting 2026")?.key, "sfn");
assert.equal(identifyMeeting("ISA 2026", "ISA 2026 Preview 1: Acoramidis, Vutrisiran")?.displayName, "ISA 2026");
assert.equal(identifyMeeting("XX International Symposium on Amyloidosis 2026")?.key, "isa");
assert.equal(identifyMeeting("Visa rules for travelling clinicians 2026"), null);
assert.equal(identifyMeeting("HLTH 2026", "HLTH 2026: Noom Band, League AI, Apple Study")?.displayName, "HLTH 2026");
assert.equal(identifyMeeting("A health technology roundup 2026"), null);
assert.equal(identifyMeeting("CTOS 2026", "CTOS 2026: Eftisarc-Neo Survival, Ozekibart Ewing Sarcoma Data")?.displayName, "CTOS 2026");
assert.equal(identifyMeeting("Connective Tissue Oncology Society 2026 Annual Meeting")?.key, "ctos");
assert.equal(identifyMeeting("ENA 2026", "ENA 2026: ERAS-0015 and RASONQUE Plus Chemo in Pancreatic Cancer")?.displayName, "ENA 2026");
assert.equal(identifyMeeting("EORTC-NCI-AACR Symposium 2026")?.key, "ena");
assert.equal(identifyMeeting("AACR 2026")?.key, "aacr");
assert.equal(identifyMeeting("IKCS 2026", "IKCS 2026: Immunotherapy Retry Flops in Kidney Cancer; New XmAb819 Bispecific Shows 27% Response")?.displayName, "IKCS 2026");
assert.equal(identifyMeeting("International Kidney Cancer Symposium North America 2026")?.key, "ikcs");
assert.equal(identifyMeeting("ASN Kidney Week 2026")?.key, "kidneyweek");
assert.equal(identifyMeeting("RSNA 2026", "RSNA 2026 Preview 4: Breast Density Rose in 62.5% on GLP-1 Drugs")?.displayName, "RSNA 2026");
assert.equal(identifyMeeting("Radiological Society of North America Annual Meeting 2026")?.key, "rsna");
assert.equal(identifyMeeting("Transnational rsna-like words 2026"), null);
assert.equal(identifyMeeting("CTAD 2026", "CTAD 2026 Update 7: LEADER Lecanemab")?.key, "ctad");
assert.equal(identifyMeeting("Advances in clinical neuroscience 2026"), null);
assert.equal(identifyMeeting("ASCO Quality Care Symposium 2026")?.displayName, "ASCO Quality Care Symposium 2026");
assert.equal(identifyMeeting("ASCO Quality Care Symposium 2026: What Worked")?.key, "ascoqcs");
assert.equal(identifyMeeting("ASCO 2026 Annual Meeting")?.key, "asco");
assert.equal(identifyMeeting("United European Gastroenterology Week 2026")?.displayName, "UEG Week 2026");
assert.equal(identifyMeeting("UEG Week 2026: Abivax Obefazimod")?.displayName, "UEG Week 2026");
assert.equal(rowMatchesMeeting("Create a Story: ESMO 2026 Madrid: Incyte KRAS G12D", esmo!), true);
assert.equal(rowMatchesMeeting("ESMO 2025 Berlin highlights", esmo!), false);
assert.equal(rowMatchesMeeting("EASD 2026 Milan: retatrutide", esmo!), false);

// 2026-10-14: earlier updates on the same meeting are linked in the description.
const sampleUpdates = [
  { title: "ESMO 2026 Update 8: Moderna Melanoma Vaccine, Pfizer Sigvotatug", url: "https://www.youtube.com/watch?v=abc123", publishedAt: "2026-10-13T16:06:00Z" },
  { title: "ESMO 2026 Game Plan: The mRNA Vaccine Day", url: "https://www.youtube.com/watch?v=def456", publishedAt: "2026-10-11T22:37:00Z" }
];
const storedDescription = ["Opening line.", "Primary source: https://example.com/a", ...formatPreviousUpdatesBlock(sampleUpdates)].join("\n");
assert.deepEqual(
  extractPreviousUpdates(storedDescription),
  sampleUpdates.map(({ title, url }) => ({ title, url }))
);
assert.deepEqual(extractPreviousUpdates("Opening line.\nPrimary source: https://example.com/a"), []);
const withLinks = buildMeetingWatchMetadata({
  hourStart: new Date("2026-10-14T12:00:00Z"), slots: [], title: "ESMO 2026 Update 9: Test", meetingLabel: "ESMO 2026",
  sourceUrl: "https://example.com/source", descriptionOpening: "Opening line.",
  previousUpdates: sampleUpdates.map(({ title, url }) => ({ title, url }))
});
assert.match(withLinks.description, /Previous updates in this series:/);
assert.match(withLinks.description, /https:\/\/www\.youtube\.com\/watch\?v=abc123/);
const withoutLinks = buildMeetingWatchMetadata({
  hourStart: new Date("2026-10-14T12:00:00Z"), slots: [], title: "ESMO 2026 Update 9: Test", meetingLabel: "ESMO 2026",
  sourceUrl: "https://example.com/source", descriptionOpening: "Opening line."
});
assert.doesNotMatch(withoutLinks.description, /Previous updates in this series:/);
// 2026-10-24: the opening slide names the conference; Stories leave meetingLabel
// empty, so the conference must come through conferenceLabel.
assert.equal(buildMeetingWatchMetadata({
  hourStart: new Date("2026-10-24T12:00:00Z"), slots: [], title: "Test", meetingLabel: "Create a Story: ESMO Congress 2026",
  sourceUrl: "https://example.com/source", descriptionOpening: "Opening line."
}).conferenceLabel, "ESMO Congress 2026");

// 2026-11-02: a Story card whose first sentence has a colon ("The caveat: ...")
// must not become the opening slide's trial line.
{
  const storyCard = (title: string) => ({ at: new Date("2026-11-02T12:00:00Z"),
    segment: { title, summary: "", script: title + " More text.", riskFlags: ["prepared_story"], citations: [] }
  });
  const caveatMetadata = buildMeetingWatchMetadata({
    hourStart: new Date("2026-11-02T12:00:00Z"),
    slots: [storyCard("The TCT 2026 meeting in San Diego has started"), storyCard("The caveat: the composite is built on leakage falling")] as never,
    title: "TCT 2026 Update 1: Tricuspid Valve Wins", meetingLabel: "Create a Story: TCT 2026",
    sourceUrl: "https://example.com/source", descriptionOpening: "Opening line."
  });
  assert.notEqual(caveatMetadata.thumbnailEntity, "The caveat");
}

// 2026-11-19: the series bridge names studies from EARLIER videos; ASH 2026
// Update 7's description listed "Dfp-10917 trial" from Update 6. Bridge
// sentences must not feed "Studies covered" or tags; the rest of the card must.
{
  const bridgeCard = { at: new Date("2026-11-19T12:00:00Z"),
    segment: { title: "ASH 2026 begins December 12", summary: "",
      script: "If you learnt something new today please hit the like button and subscribe to the channel. Our last update covered the Aquila trial and the Dfp-10917 trial stopped for futility in AML; this one turns to MDS. Median survival was 11.2 months in the BX-201 trial.",
      riskFlags: ["prepared_story"], citations: [] } };
  const bridgeMetadata = buildMeetingWatchMetadata({
    hourStart: new Date("2026-11-19T12:00:00Z"), slots: [bridgeCard] as never,
    title: "ASH 2026 Update 7: Test", meetingLabel: "Create a Story: ASH 2026",
    sourceUrl: "https://example.com/source", descriptionOpening: "Opening line."
  });
  assert.doesNotMatch(bridgeMetadata.description, /Dfp-10917/);
  assert.ok(!bridgeMetadata.tags.some((tag) => /Dfp-10917/i.test(tag)));
  assert.match(bridgeMetadata.description, /BX-201 trial/);
  assert.equal(withoutSeriesBridgeSentences("First point. The update before that covered the KX-1 trial. Last point."), "First point. Last point.");
}

// 2026-10-14: hand-run renders must not default into the OneDrive-synced project
// folder; CI keeps public/rendered.
{
  const saved = { media: process.env.CONFERENCEHYPE_MEDIA_DIR, gha: process.env.GITHUB_ACTIONS, ci: process.env.CI };
  delete process.env.CONFERENCEHYPE_MEDIA_DIR;
  delete process.env.GITHUB_ACTIONS;
  delete process.env.CI;
  const local = defaultRenderPath("out.mp4");
  assert.ok(local.startsWith(os.tmpdir()), `local render path ${local} must be under the OS temp directory`);
  assert.ok(!local.includes("OneDrive") || os.tmpdir().includes("OneDrive"));
  process.env.GITHUB_ACTIONS = "true";
  assert.equal(defaultRenderPath("out.mp4"), path.join("public", "rendered", "out.mp4"));
  process.env.CONFERENCEHYPE_MEDIA_DIR = os.tmpdir();
  assert.equal(defaultRenderPath("out.mp4"), path.join(os.tmpdir(), "out.mp4"));
  if (saved.media === undefined) delete process.env.CONFERENCEHYPE_MEDIA_DIR; else process.env.CONFERENCEHYPE_MEDIA_DIR = saved.media;
  if (saved.gha === undefined) delete process.env.GITHUB_ACTIONS; else process.env.GITHUB_ACTIONS = saved.gha;
  if (saved.ci === undefined) delete process.env.CI; else process.env.CI = saved.ci;
}

// 2026-10-14: one public playlist per meeting; the new video is appended after
// any earlier delivered videos that are missing, never duplicated.
assert.equal(meetingPlaylistTitle("ESMO 2026"), "ESMO 2026 Updates | ConferenceHype");
void (async () => {
  const realFetch = globalThis.fetch;
  const inserted: string[] = [];
  let created = 0;
  const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    if (url.includes("/playlists?part=snippet&mine=true")) return json({ items: [{ id: "PLEXISTING", snippet: { title: "WCLC 2026 Updates | ConferenceHype" } }] });
    if (url.includes("/playlists?part=snippet,status") && method === "POST") { created += 1; return json({ id: "PLNEW" }); }
    if (url.includes("/playlistItems?part=snippet&playlistId=") && method === "GET") return json({ items: [{ snippet: { resourceId: { videoId: "vidA" } } }] });
    if (url.includes("/playlistItems?part=snippet") && method === "POST") { inserted.push(JSON.parse(String(init?.body)).snippet.resourceId.videoId); return json({ id: "item" }); }
    throw new Error(`unexpected request ${method} ${url}`);
  }) as typeof fetch;
  try {
    const ensured = await ensureMeetingPlaylist("token", "ESMO 2026");
    assert.deepEqual({ id: ensured.id, created: ensured.created }, { id: "PLNEW", created: true });
    assert.equal(created, 1);
    const existing = await ensureMeetingPlaylist("token", "WCLC 2026");
    assert.deepEqual({ id: existing.id, created: existing.created }, { id: "PLEXISTING", created: false });
    const synced = await syncMeetingPlaylist({ accessToken: "token", playlistId: "PLEXISTING", earlierVideoIdsOldestFirst: ["vidA", "vidB"], currentVideoId: "vidC" });
    assert.deepEqual(inserted, ["vidB", "vidC"]);
    assert.equal(synced.added, 2);
  } finally {
    globalThis.fetch = realFetch;
  }
})().then(
  () => console.log("Series playlist verification passed."),
  (error) => {
    console.error(error);
    process.exit(1);
  }
);

console.log("Story publish verification passed.");

const renderSource = readFileSync(path.join(process.cwd(), "scripts", "render-hour-broadcast.ts"), "utf8");
const thumbnailSource = readFileSync(path.join(process.cwd(), "app", "api", "youtube-thumbnail", "route.tsx"), "utf8");
assert.match(renderSource, /cleanStoryLayout: isPreparedStoryMode/);
assert.match(renderSource, /seriesLabel: isPreparedStoryMode\s*\? "BREAKING"/);
assert.match(renderSource, /seriesHeadline: isPreparedStoryRender\s*\? "BREAKING"/);
assert.match(thumbnailSource, /isCleanStoryLayout \? "100%" : "72%"/);
assert.match(thumbnailSource, /!isCleanStoryLayout \? <div/);

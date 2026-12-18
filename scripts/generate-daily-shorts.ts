import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import OpenAI from "openai";
import { z } from "zod";
import { loadEnvConfig } from "@next/env";
import { env } from "@/lib/env";
import { getBroadcastWriteoutsFromDb } from "@/lib/db";
import type { BroadcastWriteout, BroadcastWriteoutCard } from "@/lib/types";

loadEnvConfig(process.cwd());

// Picks up to SHORTS_PER_RUN already-aired broadcast cards that haven't been
// turned into a Short yet, drafts a ShortProps JSON for each via the same
// LLM pattern every other generation path in this repo uses
// (lib/generation/llm.ts), and writes each to shorts-engine/content/ for
// render_short.py and upload-short.ts to pick up next. This script only
// writes files -- it never renders or uploads anything itself, and it never
// touches YouTube.

const SHORTS_PER_RUN = 3;
const LOOKBACK_HOURS = 30;
const CONTENT_DIR = path.join(process.cwd(), "shorts-engine", "content");
const LEDGER_PATH = path.join(CONTENT_DIR, "_used-sources.json");

// Deliberately duplicated from shorts-engine/src/types.ts, not imported --
// shorts-engine is a standalone project excluded from this app's tsconfig
// (see brand.ts's identical duplication-with-a-comment for the colors). If
// the authored schema changes there, update this validator here too.
const shortPropsSchema = z.object({
  meta: z.object({
    slotId: z.string().min(1),
    youtubeTitle: z.string().min(1).max(100),
    youtubeDescription: z.string().min(1),
    hashtags: z.array(z.string()).min(1),
    relatedVideoTitle: z.string().min(1),
    relatedVideoUrl: z.string().url()
  }),
  audio: z.object({
    slide1Text: z.string().min(1),
    slide2Text: z.string().min(1),
    slide3Text: z.string().min(1),
    slide4Text: z.string().min(1),
    slide5Text: z.string().min(1),
    slide6Text: z.string().min(1)
  }),
  slide1Hook: z.object({
    badgeText: z.string().min(1),
    metricPrefix: z.string(),
    metricTarget: z.number(),
    metricSuffix: z.string(),
    headline: z.string().min(1),
    footerText: z.string().min(1)
  }),
  slide2Chart: z.object({
    eyebrow: z.string().min(1),
    title: z.string().min(1),
    baselineTopLabel: z.string().min(1),
    baselineBarHeightPx: z.number().min(20).max(360),
    baselineBottomLabel: z.string().min(1),
    challengerTopLabel: z.string().min(1),
    challengerBarHeightPx: z.number().min(20).max(360),
    challengerBottomLabel: z.string().min(1),
    footerText: z.string().min(1)
  }),
  slide3Mechanism: z.object({
    eyebrow: z.string().min(1),
    sponsorTag: z.string().min(1),
    title: z.string().min(1),
    description: z.string().min(1),
    footerText: z.string().min(1)
  }),
  slide4ClinicalStakes: z.object({
    eyebrow: z.string().min(1),
    tag: z.string().min(1),
    title: z.string().min(1),
    description: z.string().min(1),
    footerText: z.string().min(1)
  }),
  slide5QualityOfLife: z.object({
    eyebrow: z.string().min(1),
    tag: z.string().min(1),
    title: z.string().min(1),
    description: z.string().min(1),
    footerText: z.string().min(1)
  }),
  slide6Bridge: z.object({
    eyebrow: z.string().min(1),
    title: z.string().min(1),
    description: z.string().min(1),
    ctaText: z.string().min(1),
    likeSubscribeText: z.string().min(1)
  })
});
type ShortProps = z.infer<typeof shortPropsSchema>;

// Calibrated against the channel's first published Short: ~95 words across
// the six slideNText fields rendered to 43 seconds, which YouTube Studio's
// own retention data showed was too long for a cold-start Short (see
// shorts-engine/README.md). Keep future Shorts in the same tested range.
const MIN_TOTAL_WORDS = 45;
const MAX_TOTAL_WORDS = 72;

type EligibleCard = {
  writeout: BroadcastWriteout;
  card: BroadcastWriteoutCard;
  sourceKey: string;
};

function wordCount(text: string) {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

async function loadUsedSourceKeys(): Promise<Set<string>> {
  try {
    const raw = await readFile(LEDGER_PATH, "utf-8");
    const parsed = JSON.parse(raw) as { usedKeys?: string[] };
    return new Set(parsed.usedKeys ?? []);
  } catch {
    return new Set();
  }
}

async function saveUsedSourceKeys(keys: Set<string>) {
  await mkdir(CONTENT_DIR, { recursive: true });
  await writeFile(LEDGER_PATH, JSON.stringify({ usedKeys: Array.from(keys).sort() }, null, 2) + "\n", "utf-8");
}

// allowStale=false applies the normal LOOKBACK_HOURS freshness window.
// allowStale=true drops that window entirely and considers every delivered
// broadcast getBroadcastWriteoutsFromDb returns (already newest-first) --
// used as a fallback so a quiet stretch with nothing newly aired still
// surfaces the most recent still-unused material instead of posting
// nothing. Prints stage-by-stage counts either way so an empty result is
// diagnosable from the run's own log instead of a bare "nothing found".
async function getEligibleCards(allowStale: boolean): Promise<EligibleCard[]> {
  const writeouts = await getBroadcastWriteoutsFromDb(100);
  if (!writeouts) {
    console.log("  getBroadcastWriteoutsFromDb returned null (Supabase not configured?).");
    return [];
  }

  const cutoff = allowStale ? 0 : Date.now() - LOOKBACK_HOURS * 60 * 60 * 1000;
  const used = await loadUsedSourceKeys();
  const eligible: EligibleCard[] = [];
  let deliveredCount = 0;
  let withinWindowCount = 0;

  for (const writeout of writeouts) {
    if (writeout.status !== "queued" || !writeout.youtubeVideoId || !writeout.youtubeUrl) continue;
    deliveredCount += 1;
    if (new Date(writeout.startsAt).getTime() < cutoff) continue;
    withinWindowCount += 1;

    for (const card of writeout.cards) {
      if (card.kind !== "content") continue;
      if (!card.script?.trim() || !card.sourceUrl?.trim()) continue;
      if (card.riskFlags?.length) continue;
      const sourceKey = `${writeout.id}:${card.position}`;
      if (used.has(sourceKey)) continue;
      eligible.push({ writeout, card, sourceKey });
    }
  }
  console.log(
    `  (${allowStale ? "no time limit" : `last ${LOOKBACK_HOURS}h`}) fetched ${writeouts.length} writeouts, ` +
    `${deliveredCount} successfully delivered, ${withinWindowCount} in window, ${eligible.length} eligible unused cards.`
  );
  return eligible;
}

// Cheap, deterministic heuristic (no LLM cost) for "does this card contain a
// Short-worthy head-to-head result" -- counts numeric/percentage tokens and
// comparison language. This only ranks candidates; the LLM never sees this
// score, and a low-scoring broadcast with no real comparative data simply
// won't produce any Shorts that day rather than forcing a weak one.
function scoreCard(card: BroadcastWriteoutCard): number {
  const text = card.script ?? "";
  const percentMatches = text.match(/\d+(\.\d+)?\s?%/g)?.length ?? 0;
  const numberMatches = text.match(/\b\d+(\.\d+)?\b/g)?.length ?? 0;
  const comparisonWords = (text.match(/\bversus\b|\bcompared (with|to)\b|\bvs\.?\b/gi) ?? []).length;
  const lengthPenalty = text.length < 400 || text.length > 6000 ? -10 : 0;
  return percentMatches * 3 + numberMatches + comparisonWords * 4 + lengthPenalty;
}

// Generic clinical-trial-report words that don't carry disease/drug-specific
// topic signal -- excluded so two cards both titled "X Boosts Response Rate
// in a Phase 3 Trial" aren't treated as "the same topic" just because they
// share boilerplate, while two cards that both genuinely say "Myelofibrosis"
// are correctly flagged as overlapping.
const GENERIC_TITLE_WORDS = new Set([
  "trial", "trials", "study", "studies", "phase", "shows", "show", "results", "result",
  "data", "with", "versus", "vs", "in", "for", "and", "the", "of", "to", "at", "on",
  "from", "after", "boosts", "boost", "improves", "improve", "delivers", "deliver",
  "sustained", "sustains", "response", "responses", "responders", "outcomes", "outcome",
  "safety", "efficacy", "year", "years", "long-term", "update", "updated", "final",
  "primary", "secondary", "follow-up", "followup", "new", "newly", "diagnosed",
  "untreated", "previously", "relapsed", "refractory", "first-line", "second-line",
  "rate", "rates", "survival", "free", "term", "yields", "yield", "demonstrates",
  "demonstrate", "improved", "increases", "increase", "reduces", "reduce", "confirms",
  "confirmed", "analysis", "interim", "long", "durable", "sustained"
]);

function significantTitleWords(title: string): Set<string> {
  return new Set(
    title
      .toLowerCase()
      .replace(/[^a-z0-9\s-]/g, " ")
      .split(/\s+/)
      .filter((word) => word.length > 3 && !GENERIC_TITLE_WORDS.has(word))
  );
}

// Picks up to `count` candidates. Two levels of diversity, both keyed off
// the card's own title (disease/drug names survive; trial-report boilerplate
// like "Phase 3" or "Boosts Response Rate" is filtered out first):
//   1. Strict pass: distinct source broadcast AND no shared significant
//      title word with any already-picked candidate -- this is what
//      actually stops two different hematology broadcasts both surfacing,
//      say, two different myelofibrosis trials.
//   2. Relaxed pass: distinct source broadcast only, if the pool wasn't
//      topically diverse enough to fill `count` under the strict rule.
// There is deliberately no third "same broadcast" fallback: on a thin or
// repetitive day this returns fewer than `count` Shorts rather than ever
// posting two pointing at the same underlying video.
function selectDiverseCandidates(cards: EligibleCard[], count: number): EligibleCard[] {
  const scored = cards
    .map((entry) => ({ entry, score: scoreCard(entry.card), words: significantTitleWords(entry.card.title) }))
    .sort((a, b) => b.score - a.score);

  const selected: typeof scored = [];
  const usedWriteoutIds = new Set<string>();

  for (const candidate of scored) {
    if (selected.length >= count) break;
    if (usedWriteoutIds.has(candidate.entry.writeout.id)) continue;
    const overlapsExisting = selected.some((picked) =>
      [...candidate.words].some((word) => picked.words.has(word))
    );
    if (overlapsExisting) continue;
    selected.push(candidate);
    usedWriteoutIds.add(candidate.entry.writeout.id);
  }

  if (selected.length < count) {
    for (const candidate of scored) {
      if (selected.length >= count) break;
      if (selected.includes(candidate)) continue;
      if (usedWriteoutIds.has(candidate.entry.writeout.id)) continue;
      selected.push(candidate);
      usedWriteoutIds.add(candidate.entry.writeout.id);
    }
  }

  return selected.map((candidate) => candidate.entry);
}

const FEW_SHOT_EXAMPLE = {
  meta: {
    slotId: "2026-12-14-ash-oasis2",
    youtubeTitle: "ASH 2026: Venetoclax Nearly Doubles MRD Clearance in MCL #Shorts",
    youtubeDescription:
      "OASIS-2 (ASH 2026, abstract 1015): adding fixed-duration venetoclax to ibrutinib plus anti-CD20 therapy raised end-of-cycle-6 MRD negativity from 55.0% to 81.5% in previously untreated mantle cell lymphoma (randomized phase 2, n=210).\n\nSource: Steven Le Gouill et al., Blood, ASH 2026 abstract 1015. https://doi.org/10.1182/blood-2026-1015\n\nAudience: Hematologists, Oncologists, Physicians, Advanced Practice Providers (APPs).\n\n#ASH2026 #OASIS2 #MantleCellLymphoma",
    hashtags: ["#Shorts", "#ASH2026", "#MantleCellLymphoma", "#Hematology", "#Oncology"],
    relatedVideoTitle: "Hematology Marathon Broadcast #ASH2026 Day 4, Morning | ConferenceHype",
    relatedVideoUrl: "https://www.youtube.com/watch?v=t1mkIQPPABg"
  },
  audio: {
    slide1Text: "81.5% of untreated mantle cell lymphoma patients went MRD-negative in OASIS-2.",
    slide2Text: "Nearly double the 55% rate with ibrutinib and anti-CD20 alone.",
    slide3Text: "The difference: adding venetoclax to that regimen.",
    slide4Text: "Only the venetoclax arm cleared the trial's 64% efficacy bar.",
    slide5Text: "Two-year survival also favored venetoclax: 90.3% versus 85.7%.",
    slide6Text: "Full breakdown linked below. Like and subscribe for more. ConferenceHype is AI commentary only, not medical advice."
  },
  slide1Hook: {
    badgeText: "ASH 2026 - PHASE 2 TRIAL",
    metricPrefix: "",
    metricTarget: 82,
    metricSuffix: "%",
    headline: "MRD-NEGATIVE IN UNTREATED MCL",
    footerText: "OASIS-2 TRIAL - ASH 2026 HEMATOLOGY MARATHON"
  },
  slide2Chart: {
    eyebrow: "HEAD-TO-HEAD",
    title: "MRD Negativity at End of Cycle 6",
    baselineTopLabel: "55.0%",
    baselineBarHeightPx: 243,
    baselineBottomLabel: "Ibrutinib + Anti-CD20",
    challengerTopLabel: "81.5%",
    challengerBarHeightPx: 360,
    challengerBottomLabel: "+ Venetoclax (OASIS-2)",
    footerText: "Absolute gain: +26.5 percentage points - n=210"
  },
  slide3Mechanism: {
    eyebrow: "THERAPY & TARGET",
    sponsorTag: "OASIS-2 TRIAL",
    title: "Adding Venetoclax to Ibrutinib + Anti-CD20",
    description: "Fixed-duration venetoclax layered onto standard ibrutinib plus an anti-CD20 antibody in previously untreated mantle cell lymphoma.",
    footerText: "Randomized phase 2 - 210 patients, ages 18-80"
  },
  slide4ClinicalStakes: {
    eyebrow: "CLINICAL STAKES",
    tag: "CHECK MET EFFICACY THRESHOLD",
    title: "Only the Venetoclax Arm Cleared the Bar",
    description: "The protocol needed 64% or higher MRD negativity to call an arm effective. Ibrutinib + anti-CD20 alone missed at 55.0%.",
    footerText: "Pre-specified efficacy threshold, not a post hoc comparison"
  },
  slide5QualityOfLife: {
    eyebrow: "PATIENT IMPACT",
    tag: "CHECK DURABLE DISEASE CONTROL",
    title: "2-Year Survival Also Favored Venetoclax",
    description: "Progression-free survival was 90.3% vs 85.7% at 2 years, with comparable overall survival -- deeper remission tracked with better durability.",
    footerText: "Median follow-up 24 months - longer follow-up still needed"
  },
  slide6Bridge: {
    eyebrow: "FULL BREAKDOWN",
    title: "FULL OASIS-2 TRIAL BREAKDOWN",
    description: "Dive into the complete data, adverse events, and where this fits in the ASH 2026 mantle cell lymphoma landscape.",
    ctaText: "TAP LINKED VIDEO BELOW",
    likeSubscribeText: "LIKE + SUBSCRIBE"
  }
};

function buildPrompt(entry: EligibleCard) {
  const { writeout, card } = entry;
  return `You are drafting one ConferenceHype YouTube Short: a 6-slide, ~25-30 second vertical video summarizing one clinical-trial or medical-research finding. Return ONLY valid JSON matching the exact shape of the example below -- same keys, same nesting, no extra or missing fields.

HARD RULES:
- Use only facts stated in the source script below. Never invent a number, company name, sponsor, drug mechanism, or clinical significance not present in it.
- Never guess pharma sponsorship or ownership unless the source explicitly states it.
- Lead slide1Text with the single most important number first -- no "At [meeting]..." preamble before it.
- Never predict adoption, approval, or future trial outcomes. Describe only what the data already show.
- slide6Text must end with exactly this sentence, verbatim: "ConferenceHype is AI commentary only, not medical advice."
- The combined word count of all six slideNText fields together must be between ${MIN_TOTAL_WORDS} and ${MAX_TOTAL_WORDS} words. This is a hard budget calibrated from real production data (a longer first attempt measurably hurt retention) -- count carefully and trim rather than exceed it.
- slide2Chart's baselineBarHeightPx/challengerBarHeightPx must be proportional integers between 20 and 360, with the larger of the two real-world values getting a height at or near 360.
- meta.relatedVideoUrl must be exactly: ${writeout.youtubeUrl}
- meta.relatedVideoTitle must be exactly: ${writeout.title}
- meta.hashtags must include "#Shorts".
- meta.slotId must be exactly: ${entry.sourceKey.replace(/[^a-zA-Z0-9]+/g, "-").toLowerCase()}

EXAMPLE (different source, shown only for exact shape/style -- do not reuse its facts):
${JSON.stringify(FEW_SHOT_EXAMPLE, null, 2)}

SOURCE CARD TO DRAFT FROM:
Title: ${card.title}
Source: ${card.sourceLabel ?? "unknown"}
Source URL: ${card.sourceUrl}
Script: ${card.script}

Long-form broadcast this Short should drive traffic to:
Title: ${writeout.title}
URL: ${writeout.youtubeUrl}`;
}

async function draftShortProps(entry: EligibleCard): Promise<ShortProps> {
  if (!env.LLM_API_KEY) {
    throw new Error("LLM_API_KEY is not configured -- cannot draft Shorts.");
  }
  const client = new OpenAI({ apiKey: env.LLM_API_KEY, baseURL: env.LLM_BASE_URL });
  const response = await client.chat.completions.create({
    model: env.LLM_MODEL,
    messages: [{ role: "user", content: buildPrompt(entry) }],
    response_format: { type: "json_object" },
    temperature: 0.4
  });
  const raw = response.choices[0]?.message.content ?? "{}";
  const parsed = shortPropsSchema.parse(JSON.parse(raw));

  const totalWords = Object.values(parsed.audio).reduce((sum, text) => sum + wordCount(text), 0);
  if (totalWords < MIN_TOTAL_WORDS || totalWords > MAX_TOTAL_WORDS) {
    throw new Error(
      `Drafted Short "${parsed.meta.slotId}" has ${totalWords} narration words, outside the ${MIN_TOTAL_WORDS}-${MAX_TOTAL_WORDS} budget.`
    );
  }
  if (!parsed.audio.slide6Text.includes("ConferenceHype is AI commentary only, not medical advice.")) {
    throw new Error(`Drafted Short "${parsed.meta.slotId}" is missing the required disclaimer sentence.`);
  }
  return parsed;
}

async function main() {
  const today = new Date().toISOString().slice(0, 10);
  const outDir = path.join(CONTENT_DIR, today);
  await mkdir(outDir, { recursive: true });

  console.log(`Checking the last ${LOOKBACK_HOURS}h for fresh, unused broadcast cards...`);
  let eligible = await getEligibleCards(false);
  if (eligible.length === 0) {
    console.log("Nothing fresh -- falling back to the most recent available broadcast(s) regardless of age.");
    eligible = await getEligibleCards(true);
  }
  if (eligible.length === 0) {
    console.log("No eligible, unused broadcast cards found at all (even with no time limit). Nothing to draft today.");
    return;
  }

  const candidates = selectDiverseCandidates(eligible, SHORTS_PER_RUN);
  const used = await loadUsedSourceKeys();
  const writtenPaths: string[] = [];

  for (const entry of candidates) {
    try {
      const shortProps = await draftShortProps(entry);
      const filePath = path.join(outDir, `${shortProps.meta.slotId}.json`);
      await writeFile(filePath, JSON.stringify(shortProps, null, 2) + "\n", "utf-8");
      used.add(entry.sourceKey);
      writtenPaths.push(filePath);
      console.log(`Drafted ${filePath} from "${entry.card.title}" (${entry.writeout.title})`);
    } catch (error) {
      // One bad draft shouldn't block the other candidates for the day --
      // log it and move on, same as this repo's existing "skip the one that
      // fails validation, don't force it through" pattern elsewhere.
      console.error(`Skipped candidate "${entry.card.title}": ${(error as Error).message}`);
    }
  }

  await saveUsedSourceKeys(used);
  console.log(`\nWrote ${writtenPaths.length}/${candidates.length} Short(s).`);
  for (const p of writtenPaths) console.log(p);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});

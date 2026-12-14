// Drafts the Hematology Marathon Broadcast's narrated programs for the Grok hand-off,
// with no manual step:
//
//   grok/programs/<date>/<block>/NN.json   (status "draft")
//
// Each segment covers one ASH 2026 abstract from the committed abstract pool
// (content/broadcasts/hematology-marathon/ash-2026-abstract-pool.json, built from
// Crossref metadata for the Blood supplement). The script is written by the LLM
// configured in LLM_API_KEY / LLM_BASE_URL / LLM_MODEL, from the abstract text only,
// and checked before it is kept:
//   - 420-660 spoken words;
//   - every number in the script appears in the abstract (no invented data);
//   - no patient advice, no "talk to your doctor", no disclaimer, no URLs.
// A segment that fails three attempts is replaced by the next abstract on the theme.
// Grok then adds the day's meeting research (grok/README.md); after Grok's
// deadline the render pipeline renders the drafts as they stand.
//
// Usage: npx tsx scripts/ash-marathon/draft-programs.ts [date ...]
//   With no date: the meeting dates (Dec 13-15) whose program deadline has not passed.
//   DRAFT_SEGMENTS (default 48) segments per program; existing files are kept,
//   so a run that stops part-way resumes where it left off.

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import OpenAI from "openai";
import { GROK_PROGRAMS_DIR, NARRATIVES_DIR, OFF_LIMITS_SENTENCE, grokDeadline } from "./programs";

const POOL_FILE = "content/broadcasts/hematology-marathon/ash-2026-abstract-pool.json";
const SEGMENTS = Number(process.env.DRAFT_SEGMENTS || 48);
const PARALLEL = Number(process.env.DRAFT_PARALLEL || 4);
const PERSONAS = ["echo-sage", "kai-lennox", "talia-stone", "orion-reed", "nova-quinn", "sage-harlan", "amara-sol", "riley-knox", "grant-ivey", "luna-vale", "miles-carter", "elena-park"];

type Theme = { label: string; topics: [string, number][] };
/** What each program covers. Topic shares are filled in order; leftovers come from the first topic. */
export const PROGRAM_PLAN: Record<string, Record<string, Theme>> = {
  "2026-12-13": {
    "program-1": { label: "multiple myeloma and amyloidosis", topics: [["myeloma", 48]] },
    "program-2": { label: "acute myeloid leukemia and myelodysplastic syndromes", topics: [["aml", 34], ["mds", 14]] }
  },
  "2026-12-14": {
    "program-1": { label: "lymphoma and chronic lymphocytic leukemia", topics: [["lymphoma", 34], ["cll", 14]] },
    "program-2": { label: "classical hematology: sickle cell disease, thalassemia, bleeding, thrombosis and anemia", topics: [["benign", 48]] },
    "program-3": { label: "more trial results in lymphoma, myeloma and acute myeloid leukemia", topics: [["lymphoma", 16], ["myeloma", 16], ["aml", 16]] }
  },
  "2026-12-15": {
    "program-1": { label: "transplantation and acute lymphocytic leukemia", topics: [["transplant", 24], ["all", 24]] },
    "program-2": { label: "myeloproliferative neoplasms, chronic myeloid leukemia and more lymphoma, myeloma and leukemia", topics: [["mpn", 30], ["lymphoma", 6], ["myeloma", 6], ["aml", 6]] },
    "program-3": { label: "closing trial results in myeloma, lymphoma, chronic lymphocytic leukemia and classical hematology", topics: [["myeloma", 12], ["lymphoma", 12], ["cll", 12], ["benign", 12]] }
  }
};
/** Abstracts that company releases place on a given day, aired first in that day's matching program. */
const DAY_FIRST: Record<string, number[]> = { "2026-12-13": [3662, 4033, 5799, 6104, 846] };

type Abstract = { number: number; doi: string; title: string; topic: string; score: number; abstract: string };

function usedNumbers(): Set<number> {
  const used = new Set<number>();
  for (const root of [NARRATIVES_DIR, GROK_PROGRAMS_DIR]) {
    if (!existsSync(root)) continue;
    for (const date of readdirSync(root)) for (const block of safeList(path.join(root, date))) {
      for (const f of safeList(path.join(root, date, block)).filter((n) => n.endsWith(".json"))) {
        const text = readFileSync(path.join(root, date, block, f), "utf8");
        for (const m of text.matchAll(/blood-2026-(\d+)/g)) used.add(Number(m[1]));
      }
    }
  }
  return used;
}
function safeList(dir: string) { try { return readdirSync(dir); } catch { return []; } }

const ALL_SPELLED = /acute lymphoblastic leuka?emia(?: \(ALL\))?/gi;
const NO_GO = /disclaimer|not medical advice|educational purposes|for information only|https?:\/\/|www\.|[®™]/i;

function numbersIn(text: string) {
  return [...text.matchAll(/\d+(?:[.,]\d+)*/g)].map((m) => m[0].replace(/,/g, ""));
}
function check(narrative: string, ab: Abstract): string[] {
  const problems: string[] = [];
  const words = narrative.split(/\s+/).filter(Boolean).length;
  if (words < 420 || words > 660) problems.push(`The script has ${words} words; it must have 430-640.`);
  const source = new Set(numbersIn(`${ab.title} ${ab.abstract}`));
  const allowed = new Set([String(ab.number), "2026", "68", "1", "2", "3"]);
  const invented = [...new Set(numbersIn(narrative))].filter((n) => !source.has(n) && !allowed.has(n) && !source.has(n.replace(/\.0+$/, "")));
  if (invented.length) problems.push(`These numbers are not in the abstract: ${invented.join(", ")}. Use only numbers that appear in the abstract.`);
  const bad = narrative.split(/(?<=[.!?])\s+/).filter((s) => OFF_LIMITS_SENTENCE.test(s) || NO_GO.test(s));
  if (bad.length) problems.push(`Remove these sentences (no patient advice, no disclaimers, no links or symbols): ${bad.join(" | ")}`);
  return problems;
}

function prompt(ab: Abstract, theme: Theme, position: string) {
  return `You write one spoken segment for the Hematology Marathon Broadcast, a news broadcast covering the 68th ASH Annual Meeting (New Orleans, December 12-15, 2026) for clinicians and researchers. This program covers ${theme.label}. ${position}

Write the segment about this ASH 2026 abstract, number ${ab.number}, published in the Blood supplement for the meeting:

TITLE: ${ab.title}
ABSTRACT: ${ab.abstract}

Rules:
- Conference coverage only: the question, who was studied, the design, the key numbers, safety, the authors' conclusion, and the limitations (single arm, small numbers, short follow-up, early data) that matter when reading it.
- Use only facts in the abstract. Every number you write must appear in the abstract. Do not name investigators or institutions unless the abstract does. Do not say what day or session it is presented in.
- Write numbers as digits the way the abstract gives them ("51.4 percent", "hazard ratio 0.62"); write "percent", not "%".
- No patient advice and nothing addressed to patients; never tell anyone to consult or talk to a physician, doctor or care team. No disclaimers. No URLs, no bullet points, no ® or ™.
- Open with the main finding in one or two sentences, then explain the study. Do not copy the abstract's wording or its Background/Methods/Results headings.
- Say abbreviations as a listener needs them: spell out each one on first use (except AML, ALL, CAR T, DNA), and avoid obscure ones in the title and headline.
- Write the abbreviation for acute lymphoblastic leukemia as "ALL" only.
- Spoken English in full sentences and short paragraphs separated by blank lines, 450 to 600 words. Do not greet the audience or sign off.

Return JSON only: {"title": "8-90 character segment title", "thumbnailHeadline": "8-55 character headline", "descriptionOpening": "one or two sentences, 60-400 characters", "topic": "2-6 word topic", "narrative": "the spoken script"}`;
}

async function writeSegment(client: OpenAI, ab: Abstract, theme: Theme, position: string): Promise<Record<string, string> | null> {
  const messages: OpenAI.Chat.ChatCompletionMessageParam[] = [{ role: "user", content: prompt(ab, theme, position) }];
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    let raw = "";
    try {
      const res = await client.chat.completions.create({ model: process.env.LLM_MODEL!, messages, response_format: { type: "json_object" }, temperature: 0.4 });
      raw = res.choices[0]?.message.content ?? "";
      const out = JSON.parse(raw.replace(/^```(?:json)?\s*|\s*```$/g, "")) as Record<string, string>;
      const narrative = String(out.narrative ?? "").replace(ALL_SPELLED, "acute lymphocytic leukemia").replace(/\r/g, "").trim();
      const problems = check(narrative, ab);
      if (!problems.length && out.title && out.thumbnailHeadline && out.descriptionOpening) return { ...out, narrative };
      messages.push({ role: "assistant", content: raw }, { role: "user", content: `Rewrite it. ${problems.join(" ") || "Every field is required."} Return the full JSON again.` });
    } catch (err) {
      console.warn(`  abstract ${ab.number}, attempt ${attempt}: ${(err as Error).message}`);
      if (raw) messages.push({ role: "assistant", content: raw }, { role: "user", content: "Return valid JSON only, with every field." });
    }
  }
  return null;
}

const clip = (s: string, n: number) => (s.length <= n ? s : `${s.slice(0, n - 1).replace(/\s+\S*$/, "")}…`);

async function draftProgram(client: OpenAI, date: string, block: string, theme: Theme, pool: Abstract[], used: Set<number>) {
  const dir = path.join(GROK_PROGRAMS_DIR, date, block);
  if (safeList(path.join(NARRATIVES_DIR, date, block)).length) { console.log(`${date} ${block}: committed narratives exist; skipping.`); return 0; }
  mkdirSync(dir, { recursive: true });
  const have = safeList(dir).filter((n) => /^\d+\.json$/.test(n)).length;
  if (have >= SEGMENTS) { console.log(`${date} ${block}: ${have} segments already drafted.`); return 0; }

  // The queue: day-first abstracts on the theme, then each topic's share by score.
  const topics = new Set(theme.topics.map(([t]) => t));
  const free = pool.filter((a) => !used.has(a.number));
  const queue: Abstract[] = [];
  for (const n of DAY_FIRST[date] ?? []) { const a = free.find((x) => x.number === n && topics.has(x.topic)); if (a) queue.push(a); }
  for (const [topic, share] of theme.topics) {
    const picks = free.filter((a) => a.topic === topic && !queue.includes(a)).sort((a, b) => b.score - a.score || a.number - b.number);
    queue.push(...picks.slice(0, share + 6));
  }
  const spare = free.filter((a) => topics.has(a.topic) && !queue.includes(a)).sort((a, b) => b.score - a.score);
  queue.push(...spare);

  let next = have + 1; let written = 0;
  const when = block === "program-1" ? "morning" : block === "program-3" ? "evening" : "afternoon";
  async function worker() {
    while (next <= SEGMENTS && queue.length) {
      const index = next++; const ab = queue.shift()!;
      const position = index === 1 ? "This is the program's first segment." : index === SEGMENTS ? "This is the program's last segment." : "";
      let seg = await writeSegment(client, ab, theme, position);
      let source = ab;
      while (!seg && queue.length) { source = queue.shift()!; seg = await writeSegment(client, source, theme, position); }
      if (!seg) { console.warn(`${date} ${block} ${index}: no abstract could be drafted.`); continue; }
      used.add(source.number);
      let narrative = seg.narrative;
      if (index === 1) narrative = `Welcome to the Hematology Marathon Broadcast from the 68th ASH Annual Meeting in New Orleans. This ${when} program covers ${theme.label}, drawn from the abstracts published for the meeting.\n\n${narrative}`;
      if (index === SEGMENTS) narrative = `${narrative}\n\nThat concludes this ${when} program of the Hematology Marathon Broadcast. Our coverage of ASH 2026 continues on this channel.`;
      const file = {
        title: clip(String(seg.title), 100),
        topic: clip(String(seg.topic || theme.label), 80),
        sourceUrl: `https://doi.org/${source.doi}`,
        sourceName: `Blood, ASH 2026 abstract ${source.number}`,
        articleTitle: source.title,
        specialty: "Hematology",
        descriptionOpening: clip(String(seg.descriptionOpening), 480),
        thumbnailHeadline: clip(String(seg.thumbnailHeadline), 58),
        narrative,
        personaId: PERSONAS[(index - 1) % PERSONAS.length],
        status: "draft",
        drafted_by: "claude-auto",
        drafted_at: new Date().toISOString(),
        grok: { added: [], sources: [], updated_at: null }
      };
      writeFileSync(path.join(dir, `${String(index).padStart(2, "0")}.json`), `${JSON.stringify(file, null, 2)}\n`);
      written += 1;
      console.log(`${date} ${block} ${String(index).padStart(2, "0")}: abstract ${source.number} (${source.topic}) ${file.title}`);
    }
  }
  await Promise.all(Array.from({ length: PARALLEL }, worker));
  // Close any gap a failed slot left, so the files stay numbered 01..NN.
  const names = safeList(dir).filter((n) => /^\d+\.json$/.test(n)).sort((a, b) => Number(a.split(".")[0]) - Number(b.split(".")[0]));
  const { renameSync } = await import("node:fs");
  names.forEach((name, i) => { const want = `${String(i + 1).padStart(2, "0")}.json`; if (name !== want) renameSync(path.join(dir, name), path.join(dir, want)); });
  return written;
}

async function main() {
  if (!process.env.LLM_API_KEY || !process.env.LLM_MODEL) throw new Error("LLM_API_KEY and LLM_MODEL are required to draft programs.");
  const client = new OpenAI({ apiKey: process.env.LLM_API_KEY, baseURL: process.env.LLM_BASE_URL || undefined });
  const pool = (JSON.parse(readFileSync(POOL_FILE, "utf8")) as { abstracts: Abstract[] }).abstracts;
  const used = usedNumbers();
  const now = new Date();
  const dates = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(PROGRAM_PLAN);
  let total = 0;
  for (const date of dates) {
    for (const [block, theme] of Object.entries(PROGRAM_PLAN[date] ?? {})) {
      if (now >= grokDeadline(date, block)) continue;
      total += await draftProgram(client, date, block, theme, pool, used);
    }
  }
  console.log(`Drafted ${total} segments.`);
}

if (process.argv[1]?.endsWith("draft-programs.ts")) main().catch((err) => { console.error(err); process.exit(1); });

// The Hematology Marathon Broadcast's narrated programs: two 3-hour programs a
// day that fill the 9 AM-12 PM and 3-6 PM (New Orleans time) slots between the
// video blocks. Each program is about 36 five-minute narrated segments, stored
// as Story JSON files (the Story form's fields plus personaId):
//
//   content/broadcasts/hematology-marathon/narratives/<date>/<block>/NN.json
//
// where <block> is program-1 (9-12) or program-2 (3-6). Segments are rendered
// in shards of SHARD_SIZE by .github/workflows/hematology-marathon-programs.yml
// and kept as artifacts named by artifactName(); the broadcast workflow
// downloads the shards of a program and streams them in order.
//
// CLI:
//   npx tsx scripts/ash-marathon/programs.ts plan       -> JSON matrix of every shard
//   npx tsx scripts/ash-marathon/programs.ts shards <date> <block>
//                                                        -> "index<TAB>artifact name" lines
//   npx tsx scripts/ash-marathon/programs.ts files <date> <block> <index>
//                                                        -> the shard's JSON files, one per line

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

export const NARRATIVES_DIR = "content/broadcasts/hematology-marathon/narratives";
// breast-b: the narrated opening of the Breast Cancer Marathon Broadcast's
// 2-6 PM part on Dec 11 (.github/workflows/breast-cancer-marathon-broadcast.yml).
// program-3: Sat Dec 12, aired at the start of the 7 PM Eastern evening block (blocks.ts LEAD_PROGRAMS).
// program-4: Sun Dec 13, the Sunday ASH press-briefing stories, aired at the start of the 7 PM and 10 PM Eastern blocks.
export const PROGRAM_BLOCKS = ["program-1", "program-2", "breast-b", "program-3", "program-4"] as const;
export const SHARD_SIZE = 6;
// Bump to re-render every shard after a change to how segments are rendered.
const RENDER_VERSION = "1";

// Grok hand-off (from Dec 13): Claude writes each program's draft segments to
//   grok/programs/<date>/<block>/NN.json   (status "draft")
// Grok adds day-of meeting research and sets status "grok-ready". A segment is
// rendered once it is grok-ready, or as written once the Grok deadline (block
// start minus GROK_DEADLINE_HOURS) has passed, so the slot never goes empty.
// See grok/README.md.
export const GROK_PROGRAMS_DIR = "grok/programs";
export const GROK_DEADLINE_HOURS = 4;
/** Program start times, New Orleans (US Central, UTC-6 in December). */
const PROGRAM_START_CT: Record<string, string> = { "program-1": "09:00", "program-2": "15:00", "program-3": "18:00" };

export function grokDeadline(date: string, block: string) {
  const start = new Date(`${date}T${PROGRAM_START_CT[block] ?? "09:00"}:00-06:00`);
  return new Date(start.getTime() - GROK_DEADLINE_HOURS * 3600 * 1000);
}

function listJson(dir: string, rel: string) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => /^\d+\.json$/.test(name))
    .sort((a, b) => Number(a.split(".")[0]) - Number(b.split(".")[0]))
    .map((name) => path.join(rel, name));
}

/** Every segment file of a program, ready or not (decides whether the slot airs). */
export function allProgramFiles(date: string, block: string, root = process.cwd()) {
  const committed = listJson(path.join(root, NARRATIVES_DIR, date, block), path.join(NARRATIVES_DIR, date, block));
  if (committed.length > 0) return committed;
  return listJson(path.join(root, GROK_PROGRAMS_DIR, date, block), path.join(GROK_PROGRAMS_DIR, date, block));
}

/** The segment files to render now: committed narratives, or Grok-ready files (all files after the deadline). */
export function programFiles(date: string, block: string, root = process.cwd(), now = new Date()) {
  const files = allProgramFiles(date, block, root);
  if (!files[0]?.startsWith(GROK_PROGRAMS_DIR)) return files;
  if (now.getTime() >= grokDeadline(date, block).getTime()) return files;
  return files.filter((file) => {
    try { return JSON.parse(readFileSync(path.join(root, file), "utf8")).status === "grok-ready"; } catch { return false; }
  });
}

export function hasProgram(date: string, block: string, root = process.cwd()) {
  return allProgramFiles(date, block, root).length > 0;
}

// Conference coverage only: no patient advice, no "consult your doctor", and no
// disclaimer inside the story (the renderer adds one disclaimer at the end).
export const OFF_LIMITS_SENTENCE = /medical advice|care team|consult (?:your|their|a) |(?:talk|speak) (?:to|with) (?:your|their) (?:doctor|physician|oncologist|hematologist|clinician)|ask (?:your|their) (?:doctor|physician)|your own care|anyone's own care|for patients, the take-home|patients should (?:ask|talk|speak|discuss)/i;
const STORY_KEYS = ["title", "topic", "sourceUrl", "sourceName", "articleTitle", "specialty", "descriptionOpening", "thumbnailHeadline", "narrative", "personaId"] as const;

const FIELD_MAX: Record<string, number> = { title: 100, topic: 160, sourceName: 120, articleTitle: 300, specialty: 80, descriptionOpening: 500, thumbnailHeadline: 58 };

export function renderableSegment(raw: Record<string, unknown>) {
  const out: Record<string, unknown> = {};
  for (const key of STORY_KEYS) if (raw[key] !== undefined) out[key] = raw[key];
  // Keep within the Story form's limits (lib/story/preparedStory.ts), whoever edited the file.
  for (const [key, max] of Object.entries(FIELD_MAX)) {
    const value = out[key];
    if (typeof value === "string" && value.trim().length > max) out[key] = `${value.trim().slice(0, max - 1).replace(/\s+\S*$/, "")}…`;
  }
  const narrative = String(raw.narrative ?? "");
  out.narrative = narrative
    .split(/\n{2,}/)
    .map((para) => (para.match(/[^.!?]+(?:[.!?]+["')\]]*|$)\s*/g) ?? [para]).filter((s) => !OFF_LIMITS_SENTENCE.test(s)).join("").trim())
    .filter(Boolean)
    .join("\n\n");
  return out;
}

export function shards(date: string, block: string, root = process.cwd()) {
  const files = programFiles(date, block, root);
  const out: { date: string; block: string; index: number; files: string[]; name: string }[] = [];
  for (let start = 0, index = 1; start < files.length; start += SHARD_SIZE, index += 1) {
    const part = files.slice(start, start + SHARD_SIZE);
    const hash = createHash("sha256").update(RENDER_VERSION);
    for (const file of part) hash.update(file).update(readFileSync(path.join(root, file)));
    const tag = hash.digest("hex").slice(0, 10);
    out.push({ date, block, index, files: part, name: `hm-program-${date}-${block}-${String(index).padStart(2, "0")}-${tag}` });
  }
  return out;
}

export function allShards(root = process.cwd()) {
  const dates = new Set<string>();
  for (const dir of [NARRATIVES_DIR, GROK_PROGRAMS_DIR]) {
    const base = path.join(root, dir);
    if (existsSync(base)) for (const date of readdirSync(base)) if (/^\d{4}-\d{2}-\d{2}$/.test(date)) dates.add(date);
  }
  return [...dates].sort().flatMap((date) => PROGRAM_BLOCKS.flatMap((block) => shards(date, block, root)));
}

if (/(^|[\/])programs\.ts$/.test(process.argv[1] ?? "")) {
  const [, , command, date, block, index] = process.argv;
  if (command === "plan") {
    console.log(JSON.stringify(allShards().map(({ date: d, block: b, index: i, name }) => ({ date: d, block: b, index: i, name }))));
  } else if (command === "shards") {
    for (const shard of shards(date, block)) console.log(`${shard.index}\t${shard.name}`);
  } else if (command === "files") {
    const shard = shards(date, block).find((s) => s.index === Number(index));
    if (!shard) throw new Error(`No shard ${index} for ${date} ${block}`);
    // Print cleaned copies (story fields only, off-limits sentences removed).
    const outDir = path.join(tmpdir(), `hm-program-${date}-${block}-${index}`);
    mkdirSync(outDir, { recursive: true });
    for (const file of shard.files) {
      const clean = renderableSegment(JSON.parse(readFileSync(file, "utf8")));
      const target = path.join(outDir, path.basename(file));
      writeFileSync(target, `${JSON.stringify(clean, null, 2)}\n`);
      console.log(target);
    }
  } else if (command) {
    throw new Error(`Unknown command "${command}"`);
  }
}

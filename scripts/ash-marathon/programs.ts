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
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

export const NARRATIVES_DIR = "content/broadcasts/hematology-marathon/narratives";
// breast-b: the narrated opening of the Breast Cancer Marathon Broadcast's
// 2-6 PM part on Dec 11 (.github/workflows/breast-cancer-marathon-broadcast.yml).
// program-3: Sat Dec 12, aired at the start of the 7 PM Eastern evening block (blocks.ts LEAD_PROGRAMS).
export const PROGRAM_BLOCKS = ["program-1", "program-2", "breast-b", "program-3"] as const;
export const SHARD_SIZE = 6;
// Bump to re-render every shard after a change to how segments are rendered.
const RENDER_VERSION = "1";

export function programFiles(date: string, block: string, root = process.cwd()) {
  const dir = path.join(root, NARRATIVES_DIR, date, block);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => /^\d+\.json$/.test(name))
    .sort((a, b) => Number(a.split(".")[0]) - Number(b.split(".")[0]))
    .map((name) => path.join(NARRATIVES_DIR, date, block, name));
}

export function hasProgram(date: string, block: string, root = process.cwd()) {
  return programFiles(date, block, root).length > 0;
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
  const base = path.join(root, NARRATIVES_DIR);
  if (!existsSync(base)) return [];
  return readdirSync(base)
    .filter((date) => /^\d{4}-\d{2}-\d{2}$/.test(date))
    .sort()
    .flatMap((date) => PROGRAM_BLOCKS.flatMap((block) => shards(date, block, root)));
}

if (process.argv[1]?.endsWith("programs.ts")) {
  const [, , command, date, block, index] = process.argv;
  if (command === "plan") {
    console.log(JSON.stringify(allShards().map(({ date: d, block: b, index: i, name }) => ({ date: d, block: b, index: i, name }))));
  } else if (command === "shards") {
    for (const shard of shards(date, block)) console.log(`${shard.index}\t${shard.name}`);
  } else if (command === "files") {
    const shard = shards(date, block).find((s) => s.index === Number(index));
    if (!shard) throw new Error(`No shard ${index} for ${date} ${block}`);
    for (const file of shard.files) console.log(file);
  } else if (command) {
    throw new Error(`Unknown command "${command}"`);
  }
}

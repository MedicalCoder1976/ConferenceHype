// Cleans a marathon lineup file right before the block's videos are fetched
// (.github/workflows/ash-marathon-broadcast.yml): every day in the file and
// its fill catalog go through cleanLineup() (schedule.ts) -- no duplicates,
// no pre-meeting previews once ASH is on, hematology-only when the block's
// FILL_TITLE_REGEX is set.
//   npx tsx scripts/ash-marathon/clean-lineup.ts IN DAY OUT AIR_DATE
// Env: FILL_TITLE_REGEX, FILL_EXCLUDE_REGEX (optional).
import { readFileSync, writeFileSync } from "node:fs";
import { cleanLineup, type LineupFilter } from "./schedule";

type Item = { video_id: string; title: string; published_at?: string; order?: number };
const [, , input, day, output, airDate] = process.argv;
if (!input || !day || !output || !airDate) throw new Error("Usage: clean-lineup.ts IN DAY OUT AIR_DATE");

const doc = JSON.parse(readFileSync(input, "utf8")) as { days: { date: string; items: Item[] }[]; catalog?: Item[] } & Record<string, unknown>;
const filter: LineupFilter = {
  date: airDate,
  includeRegex: process.env.FILL_TITLE_REGEX || undefined,
  excludeRegex: process.env.FILL_EXCLUDE_REGEX || undefined
};
let removed: string[] = [];
const days = doc.days.map((entry) => {
  const kept = cleanLineup(entry.items, filter);
  if (entry.date === day) removed = entry.items.filter((item) => !kept.includes(item)).map((item) => item.title);
  return { ...entry, items: kept.map((item, index) => ({ ...item, order: index + 1 })) };
});
// The catalog only feeds gap fill: drop previews and off-specialty titles, keep order.
const catalog = doc.catalog ? cleanLineup(doc.catalog, filter) : doc.catalog;
const kept = days.find((entry) => entry.date === day)?.items ?? [];
if (kept.length === 0) {
  // Never leave a block with nothing: air the original lineup rather than the slate.
  console.log(`::warning::Cleaning left no videos for ${day}; airing the lineup unchanged.`);
  writeFileSync(output, readFileSync(input, "utf8"));
} else {
  writeFileSync(output, `${JSON.stringify({ ...doc, days, catalog }, null, 2)}\n`);
  console.log(`Lineup ${day}: kept ${kept.length}, removed ${removed.length}`);
  for (const title of removed) console.log(`  removed: ${title}`);
}

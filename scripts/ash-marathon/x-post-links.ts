// Writes grok/x-posts/<date>/<block>.json when a Hematology Marathon block goes
// on air: the YouTube watch link, a slot for the X broadcast link, what airs,
// and draft posts. Grok composes and schedules the final posts from it
// (grok/README.md). Nothing here posts anything.
// Env: BLOCK, DAY_DATE, EVENT_TITLE, START, END, YOUTUBE_WATCH_URL, LINEUP_SUMMARY
import { mkdirSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const env = (name: string) => (process.env[name] ?? "").trim();
const date = env("DAY_DATE"), block = env("BLOCK");
if (!date || !block) throw new Error("DAY_DATE and BLOCK are required");
const dir = path.join("grok", "x-posts", date);
mkdirSync(dir, { recursive: true });
const file = path.join(dir, `${block}.json`);
const previous = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
const et = (iso: string) => iso ? new Date(iso).toLocaleString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit", weekday: "short" }) : "";
const youtube = env("YOUTUBE_WATCH_URL");
const title = env("EVENT_TITLE");
const summary = env("LINEUP_SUMMARY");
const tags = "#ASH2026 @ASH_hematology";
const record = {
  schema: "conferencehype_x_post_links_v1",
  date,
  block,
  event_title: title,
  airs_et: `${et(env("START"))} - ${et(env("END"))}`,
  starts_at_utc: env("START"),
  ends_at_utc: env("END"),
  youtube_watch_url: youtube || previous.youtube_watch_url || null,
  // Filled in by the user or Grok: the Media Studio broadcast link for this block.
  x_broadcast_url: previous.x_broadcast_url ?? null,
  what_airs: summary,
  draft_posts: [
    `Live now: ${title.replace(/ \| ConferenceHype$/, "")}. ${summary ? `${summary}. ` : ""}Watch: ${youtube || "{youtube_watch_url}"} ${tags}`.slice(0, 280),
    `Still streaming: the Hematology Marathon Broadcast from ASH 2026 in New Orleans. Watch on YouTube: ${youtube || "{youtube_watch_url}"} or on X: {x_broadcast_url} ${tags}`
  ],
  // Grok fills these in as it schedules and posts.
  grok: previous.grok ?? { status: "pending", scheduled_posts: [] },
  written_at: new Date().toISOString()
};
writeFileSync(file, `${JSON.stringify(record, null, 2)}\n`);
console.log(`Wrote ${file}`);

// The Hematology Marathon Broadcast's daily air blocks, in New Orleans time
// (US Central; the meeting is in New Orleans).
// Each broadcast day (Fri Dec 11, the lead-in day, through Tue Dec 15, 2026):
//
//   06:00-09:00  morning      } "Morning" YouTube live event
//   09:00-12:00  program-1    } narrated program (see programs.ts)
//   12:00-15:00  afternoon    } "Afternoon" YouTube live event
//   15:00-18:00  program-2    } narrated program
//   18:00-21:00  evening-1    } "Evening" YouTube live event, 6 hours, in two
//   21:00-24:00  evening-2    } 3-hour runs (GitHub caps a job at 6 hours)
//
// Every video block plays that day's lineup from playlist.json from the top;
// the evening event therefore plays it twice. A program block airs only on
// days that have narratives for it; otherwise that slot stays free and the
// morning/afternoon event ends at 9 AM / 3 PM. Central time in December is
// UTC-6 (no DST change during the meeting).
//
// CLI (used by the workflow):
//   npx tsx scripts/ash-marathon/blocks.ts resolve <block> [now ISO] [Central date]
// prints KEY=VALUE lines: date, day_number, start, end, event, title, ...
// Exits 0 with go=false when the block is not due (outside its window).

import { MEETING_DAYS } from "./schedule";
import { hasProgram } from "./programs";

export const BROADCAST_NAME = "Hematology Marathon Broadcast";
const CT_OFFSET = "-06:00";

export type BlockId = "morning" | "midday" | "program-1" | "afternoon" | "program-2" | "evening-1" | "evening-2";
export type Block = { id: BlockId; startEt: string; hours: number; event: "morning" | "afternoon" | "evening"; eventLabel: string; endsEvent: boolean; program?: boolean; followedBy?: BlockId; onlyDates?: string[] };

export const BLOCKS: Block[] = [
  { id: "morning", startEt: "06:00", hours: 3, event: "morning", eventLabel: "Morning", endsEvent: true, followedBy: "program-1" },
  // Friday's free program-1 slot, filled with videos from 10 AM to the 12 PM block.
  { id: "midday", startEt: "10:00", hours: 2, event: "morning", eventLabel: "Midday", endsEvent: true, onlyDates: ["2026-12-11"] },
  { id: "program-1", startEt: "09:00", hours: 3, event: "morning", eventLabel: "Morning", endsEvent: true, program: true },
  { id: "afternoon", startEt: "12:00", hours: 3, event: "afternoon", eventLabel: "Afternoon", endsEvent: true, followedBy: "program-2" },
  { id: "program-2", startEt: "15:00", hours: 3, event: "afternoon", eventLabel: "Afternoon", endsEvent: true, program: true },
  { id: "evening-1", startEt: "18:00", hours: 3, event: "evening", eventLabel: "Evening", endsEvent: false, followedBy: "evening-2" },
  { id: "evening-2", startEt: "21:00", hours: 3, event: "evening", eventLabel: "Evening", endsEvent: true }
];

/** Blocks that do not air on a given date (Central). Fri Dec 11: off air from 10 PM Eastern. */
export const SKIPPED_BLOCKS: Record<string, BlockId[]> = { "2026-12-11": ["evening-2"] };
/** Per-date changes to a block's start and length. Sat Dec 12: on air from 6 AM Eastern (5 AM Central). */
export const BLOCK_OVERRIDES: Record<string, Partial<Record<BlockId, { startEt: string; hours: number }>>> = {
  "2026-12-12": { morning: { startEt: "05:00", hours: 4 } }
};
/** Blocks that air the channel's newest ASH uploads (picked at prep time) instead of the day's lineup. */
export const NEWEST_ASH_BLOCKS: Record<string, BlockId[]> = {
  "2026-12-12": ["afternoon"],
  "2026-12-13": ["afternoon"]
};
/**
 * Blocks that air a lineup from content/broadcasts/ash-2026-marathon/lineups/<date>.json
 * (its days[].date is the block id) instead of the day's lineup in playlist.json.
 * Sat Dec 12 evening: hematology-only lineups, so the evening does not repeat the morning.
 */
export const LINEUP_FILE_BLOCKS: Record<string, BlockId[]> = {
  "2026-12-12": ["evening-1", "evening-2"],
  // Sun-Tue: hematology-only lineups for every video block except the newest-ASH afternoon.
  "2026-12-13": ["morning", "evening-1", "evening-2"],
  // Mon-Tue: evening-1 opens with a narrated program; its library lineup only fills what is left.
  "2026-12-14": ["evening-1"],
  "2026-12-15": ["evening-1"]
};
/**
 * Mon-Tue no-repeat day plan (build-playlist.ts fresh-ash): every ASH 2026 update
 * airs once a day and the day's new uploads air in the next block.
 *   morning    the newest 3 hours of ASH 2026 updates (published before 3:30 AM CT)
 *   afternoon  uploads since 3:30 AM CT, then the rest of the updates
 *   evening-2  uploads since 9:30 AM CT, then the hematology library
 * Each falls back to its library lineup in lineups/<date>.json.
 */
export function freshLineup(date: string, block: BlockId): string {
  if (date !== "2026-12-14" && date !== "2026-12-15") return "";
  const cutoff = `${date}T09:30:00Z`;
  const tail = `tail=${LINEUPS_DIR}/${date}.json#${block}`;
  if (block === "morning") return `fresh:skip=0;cutoff=${cutoff};${tail}`;
  if (block === "afternoon") return `fresh:skip=10800;cutoff=${cutoff};lead=${cutoff};until=${date}T15:30:00Z;${tail}`;
  if (block === "evening-2") return `fresh:skip=99999999;lead=${date}T15:30:00Z;${tail}`;
  return "";
}
export const LINEUPS_DIR = "content/broadcasts/ash-2026-marathon/lineups";
/** A narrated program (programs.ts) aired at the start of a video block, before its videos. */
export const LEAD_PROGRAMS: Record<string, Partial<Record<BlockId, string>>> = {
  "2026-12-12": { "evening-1": "program-3" },
  // Mon-Tue: a third narrated program (drafted for Grok) fills the 7-10 PM Eastern block.
  "2026-12-14": { "evening-1": "program-3" },
  "2026-12-15": { "evening-1": "program-3" }
};
/** From this date only hematology videos fill gaps left by videos that could not be fetched. */
const HEMATOLOGY_FILL_FROM = "2026-12-12";
export const HEMATOLOGY_TITLE_REGEX =
  "\\b(ASH 20|IMS ?20|IMS26|myeloma|leuka?emia|lymphoma|AML|CLL|MDS|MPN|hematolog|haematolog|sickle|GVHD|thalass|hemophilia|ITP|PNH|amyloid|myelofibrosis|Waldenstr)";
/** ...but not mixed-specialty or company-news videos that happen to name a blood cancer. */
export const NON_HEMATOLOGY_TITLE_REGEX = "(Cardiology|Surgery|Pfizer Beats|ESMO|ACR |ASCO|TCT 20)";
/** Hashtag in the event titles from Sat Dec 12 on. */
const TITLE_TAG_FROM = "2026-12-12";

const skipped = (date: string, id: BlockId) => (SKIPPED_BLOCKS[date] ?? []).includes(id);

/** Human-readable schedule, written into playlist.json. */
export const AIR_SCHEDULE =
  "Daily Dec 11-15, New Orleans time (US Central): videos 6-9 AM, 12-3 PM and 6 PM-12 AM; narrated 3-hour programs 9 AM-12 PM and 3-6 PM on days that have them (from Dec 12).";

/** How long before a block's start a run may begin preparing (download + normalize). */
export const PREP_WINDOW_MS = 150 * 60 * 1000;
/** Do not start a run with less than this much air time left in the block. */
export const MIN_AIR_MS = 10 * 60 * 1000;

export function blockTimes(block: Block, etDate: string) {
  const override = BLOCK_OVERRIDES[etDate]?.[block.id];
  const start = new Date(`${etDate}T${override?.startEt ?? block.startEt}:00${CT_OFFSET}`);
  const end = new Date(start.getTime() + (override?.hours ?? block.hours) * 3600 * 1000);
  return { start, end };
}

export function eventTitle(block: Block, etDate: string) {
  const day = MEETING_DAYS.indexOf(etDate) + 1;
  const tag = etDate >= TITLE_TAG_FROM ? " #ASH2026" : "";
  return `${BROADCAST_NAME}${tag} Day ${day}, ${block.eventLabel} | ConferenceHype`.slice(0, 100);
}

/**
 * Finds the meeting date whose occurrence of this block is due at `now`:
 * from PREP_WINDOW before its start until MIN_AIR before its end.
 */
export function resolveBlock(blockId: string, now: Date, etDate?: string) {
  const block = BLOCKS.find((b) => b.id === blockId);
  if (!block) throw new Error(`Unknown block "${blockId}". Use one of: ${BLOCKS.map((b) => b.id).join(", ")}`);
  const dates = etDate ? [etDate] : MEETING_DAYS;
  for (const date of dates) {
    if (!MEETING_DAYS.includes(date)) throw new Error(`${date} is not a meeting day (${MEETING_DAYS.join(", ")}).`);
    if (block.onlyDates && !block.onlyDates.includes(date)) continue;
    if (skipped(date, block.id)) continue;
    const { start, end } = blockTimes(block, date);
    if (block.program && !hasProgram(date, block.id) && !etDate) continue;
    const due = now.getTime() >= start.getTime() - PREP_WINDOW_MS && now.getTime() <= end.getTime() - MIN_AIR_MS
      && (!block.program || hasProgram(date, block.id));
    if (due || etDate) {
      // The morning/afternoon event runs on into its program when the day has one.
      // An event also ends early when the block that would continue it is skipped.
      const follower = block.followedBy;
      const endsEvent = follower
        ? skipped(date, follower) || (follower.startsWith("program") && !hasProgram(date, follower))
        : block.endsEvent;
      return { go: due, block, date, dayNumber: MEETING_DAYS.indexOf(date) + 1, start, end, endsEvent, title: eventTitle(block, date) };
    }
  }
  return { go: false, block, date: "", dayNumber: 0, start: null, end: null, endsEvent: block.endsEvent, title: "" };
}

if (process.argv[2] === "resolve") {
  const [, , , blockId, nowArg, dateArg] = process.argv;
  const r = resolveBlock(blockId, nowArg ? new Date(nowArg) : new Date(), dateArg || undefined);
  const lines = {
    go: String(r.go),
    block: r.block.id,
    date: r.date,
    day_number: String(r.dayNumber),
    start: r.start?.toISOString() ?? "",
    end: r.end?.toISOString() ?? "",
    end_epoch: r.end ? String(Math.floor(r.end.getTime() / 1000)) : "",
    start_epoch: r.start ? String(Math.floor(r.start.getTime() / 1000)) : "",
    event: r.block.event,
    ends_event: String(r.endsEvent),
    program: String(Boolean(r.block.program)),
    lineup: !r.date ? "day"
      : freshLineup(r.date, r.block.id) ? freshLineup(r.date, r.block.id)
      : (NEWEST_ASH_BLOCKS[r.date] ?? []).includes(r.block.id) ? "newest-ash"
      : (LINEUP_FILE_BLOCKS[r.date] ?? []).includes(r.block.id) ? `file:${LINEUPS_DIR}/${r.date}.json#${r.block.id}`
      : "day",
    lead_program: r.date && LEAD_PROGRAMS[r.date]?.[r.block.id] && hasProgram(r.date, LEAD_PROGRAMS[r.date]![r.block.id]!) ? LEAD_PROGRAMS[r.date]![r.block.id]! : "",
    fill_regex: r.date && r.date >= HEMATOLOGY_FILL_FROM ? HEMATOLOGY_TITLE_REGEX : "",
    fill_exclude_regex: r.date && r.date >= HEMATOLOGY_FILL_FROM ? NON_HEMATOLOGY_TITLE_REGEX : "",
    seconds: r.start && r.end ? String(Math.round((r.end.getTime() - r.start.getTime()) / 1000)) : "",
    title: r.title
  };
  for (const [k, v] of Object.entries(lines)) console.log(`${k}=${v}`);
}

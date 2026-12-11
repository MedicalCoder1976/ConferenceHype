// The Hematology Marathon Broadcast's daily air blocks, in New Orleans time
// (US Central; the meeting is in New Orleans).
// Each broadcast day (Fri Dec 11, the lead-in day, through Tue Dec 15, 2026):
//
//   06:00-09:00  morning      own YouTube live event
//   09:00-12:00  (break: reserved for a separate 3-hour program)
//   12:00-15:00  afternoon    own YouTube live event
//   15:00-18:00  (break: reserved for a separate 3-hour program)
//   18:00-21:00  evening-1    } one YouTube live event, 6 hours, in two
//   21:00-24:00  evening-2    } 3-hour runs (GitHub caps a job at 6 hours)
//
// Every block plays that day's lineup from playlist.json from the top; the
// evening event therefore plays it twice. Central time in December is
// UTC-6 (no DST change during the meeting).
//
// CLI (used by the workflow):
//   npx tsx scripts/ash-marathon/blocks.ts resolve <block> [now ISO] [Central date]
// prints KEY=VALUE lines: date, day_number, start, end, event, title, ...
// Exits 0 with go=false when the block is not due (outside its window).

import { MEETING_DAYS } from "./schedule";

export const BROADCAST_NAME = "Hematology Marathon Broadcast";
const CT_OFFSET = "-06:00";

export type BlockId = "morning" | "afternoon" | "evening-1" | "evening-2";
export type Block = { id: BlockId; startEt: string; hours: number; event: "morning" | "afternoon" | "evening"; eventLabel: string; endsEvent: boolean };

export const BLOCKS: Block[] = [
  { id: "morning", startEt: "06:00", hours: 3, event: "morning", eventLabel: "Morning", endsEvent: true },
  { id: "afternoon", startEt: "12:00", hours: 3, event: "afternoon", eventLabel: "Afternoon", endsEvent: true },
  { id: "evening-1", startEt: "18:00", hours: 3, event: "evening", eventLabel: "Evening", endsEvent: false },
  { id: "evening-2", startEt: "21:00", hours: 3, event: "evening", eventLabel: "Evening", endsEvent: true }
];

/** Human-readable schedule, written into playlist.json. */
export const AIR_SCHEDULE =
  "Daily Dec 11-15, New Orleans time (US Central): 6-9 AM (own YouTube event), 12-3 PM (own event), 6 PM-12 AM (one event, two 3-hour runs). 9 AM-12 PM and 3-6 PM are left free for separate programs.";

/** How long before a block's start a run may begin preparing (download + normalize). */
export const PREP_WINDOW_MS = 150 * 60 * 1000;
/** Do not start a run with less than this much air time left in the block. */
export const MIN_AIR_MS = 10 * 60 * 1000;

export function blockTimes(block: Block, etDate: string) {
  const start = new Date(`${etDate}T${block.startEt}:00${CT_OFFSET}`);
  const end = new Date(start.getTime() + block.hours * 3600 * 1000);
  return { start, end };
}

export function eventTitle(block: Block, etDate: string) {
  const day = MEETING_DAYS.indexOf(etDate) + 1;
  return `${BROADCAST_NAME} Day ${day}, ${block.eventLabel} | ConferenceHype`.slice(0, 100);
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
    const { start, end } = blockTimes(block, date);
    const due = now.getTime() >= start.getTime() - PREP_WINDOW_MS && now.getTime() <= end.getTime() - MIN_AIR_MS;
    if (due || etDate) {
      return { go: due, block, date, dayNumber: MEETING_DAYS.indexOf(date) + 1, start, end, title: eventTitle(block, date) };
    }
  }
  return { go: false, block, date: "", dayNumber: 0, start: null, end: null, title: "" };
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
    ends_event: String(r.block.endsEvent),
    title: r.title
  };
  for (const [k, v] of Object.entries(lines)) console.log(`${k}=${v}`);
}

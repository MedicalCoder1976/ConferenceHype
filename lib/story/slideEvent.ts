import { CONFERENCE_CATALOG } from "@/lib/conferences/catalog";
import { identifyMeeting, TRENDING_KEY, YEAR_END_KEY } from "@/lib/story/meetingUpdateNumbering";

// Operator rule (2026-12-26): the opening slide shows, in bold, the name of the
// conference being covered, its location and its dates. A TRENDING Story about
// an event outside the registry (BIO Partnering, GenScript Forum) used to show
// "TRENDING IN MEDICINE 2026" there, with no location or event dates.
//
// The Story package can name the event (eventName, eventLocation, eventDates);
// otherwise a registry meeting's city and dates come from the site's catalog.
//
// Operator rule (2026-12-27): when the video covers a published paper, the
// slide also names the journal ("Published in Annals of Oncology").
export type SlideEvent = { name?: string; location?: string; dates?: string; journal?: string };

const FLAG = "prepared_event:";

const parts = (day: string) => {
  const date = new Date(`${day}T12:00:00Z`);
  return {
    month: new Intl.DateTimeFormat("en-US", { month: "long", timeZone: "UTC" }).format(date),
    day: date.getUTCDate(),
    year: date.getUTCFullYear()
  };
};

/** "2027-01-11","2027-01-14" -> "January 11-14, 2027" */
export function formatEventDates(startDate?: string, endDate?: string) {
  if (!startDate) return undefined;
  const start = parts(startDate);
  const end = parts(endDate ?? startDate);
  if (start.year !== end.year) return `${start.month} ${start.day}, ${start.year} - ${end.month} ${end.day}, ${end.year}`;
  if (start.month !== end.month) return `${start.month} ${start.day} - ${end.month} ${end.day}, ${end.year}`;
  return start.day === end.day ? `${start.month} ${start.day}, ${start.year}` : `${start.month} ${start.day}-${end.day}, ${end.year}`;
}

// The event travels from the publish route to the render on the opening card,
// the same way the thumbnail headline does (prepared_thumbnail:).
export function slideEventFlags(event: SlideEvent) {
  if (!event.name && !event.location && !event.dates && !event.journal) return [] as string[];
  return [FLAG + JSON.stringify({ name: event.name, location: event.location, dates: event.dates, journal: event.journal })];
}

export function slideEventFromFlags(flags: string[]): SlideEvent {
  const flag = flags.find((candidate) => candidate.startsWith(FLAG));
  if (!flag) return {};
  try {
    return JSON.parse(flag.slice(FLAG.length)) as SlideEvent;
  } catch {
    return {};
  }
}

export function resolveSlideEvent(input: { topic: string; title: string; event?: SlideEvent }): SlideEvent & { isMeeting: boolean } {
  const event = input.event ?? {};
  const identity = identifyMeeting(input.topic, input.title);
  const isMeeting = Boolean(identity && identity.key !== TRENDING_KEY && identity.key !== YEAR_END_KEY);
  const edition = isMeeting ? CONFERENCE_CATALOG[identity!.key]?.editions?.[identity!.year] : undefined;
  return {
    isMeeting,
    // A Year-End Review names its specialty: "Cardiology Year-End Review 2026".
    name: event.name || (identity?.key === YEAR_END_KEY && /year-end review/i.test(input.topic) ? input.topic : identity?.displayName) || input.topic || undefined,
    location: event.location || edition?.city,
    dates: event.dates || formatEventDates(edition?.startDate, edition?.endDate),
    ...(event.journal ? { journal: event.journal } : {})
  };
}

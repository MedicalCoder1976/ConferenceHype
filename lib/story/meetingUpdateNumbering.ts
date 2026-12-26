import type { createAdminClient } from "@/lib/supabase/admin";

// Standing operator rule (2026-10-13): once a conference has already had a
// video, every later Story on it is titled
//   "<Meeting> <Year> Update <N>: <headline>"
// where N is the number of videos already published for that conference.
// The first video on a conference carries no "Update" label.
//
// Only Story broadcasts are renamed. They live in meeting_watch_broadcasts
// and their YouTube title is the broadcast title verbatim (see
// buildMeetingWatchMetadata). Meeting Watch five-news packages and 5 Things
// to Know build their own titles and are not covered by this helper.

export const STORY_TITLE_LIMIT = 100;

type MeetingDefinition = { key: string; shortName: string; patterns: RegExp[] };

// Patterns are matched against "<meeting_label> <title>" of past broadcasts and
// against the Story topic. Acronyms are case-sensitive on purpose so a word
// such as "chest" or "ash" in a headline never matches.
export const MEETINGS: MeetingDefinition[] = [
  // Added 2026-12-26: the Year-End Review series (one Story per specialty, no
  // meeting). Titled "<Specialty> Year-End Review <Year>: <rest>" with no
  // number; gets previous-video links and a yearly playlist. FIRST in the list,
  // so a review that names ACC, ESC or ASCO is never counted as that meeting.
  { key: "yearend", shortName: "Year-End Review", patterns: [/\bYear-End Review\b/i] },
  // Added 2026-12-08: operator rule, cover the BMT Tandem Meetings (the
  // Transplantation & Cellular Therapy Meetings of ASTCT and CIBMTR) every
  // year. First in the list so a Tandem headline that also names ASH or
  // another meeting is still numbered as a Tandem video.
  { key: "tandem", shortName: "Tandem Meetings", patterns: [/\bTandem Meetings?\b/i, /\bBMT Tandem\b/i, /Transplantation (?:&|and) Cellular Therapy Meetings/i] },
  // Added 2026-11-30 with the first ESMO Asia Story. It must stay ABOVE the
  // ESMO entry, and ESMO skips "ESMO Asia", so the December Singapore meeting
  // is not labelled "ESMO 2026 Update 34" and counted with the October Madrid
  // congress videos.
  { key: "esmoasia", shortName: "ESMO Asia", patterns: [/\bESMO Asia\b/i] },
  // Added 2026-12-06 with the first ESMO IO Story. Same reason as ESMO Asia:
  // the London Immuno-Oncology & Advanced Therapies Congress must not be
  // labelled "ESMO 2026 Update 34" or counted with the Madrid congress.
  { key: "esmoio", shortName: "ESMO IO", patterns: [/\bESMO (?:IO|Immuno-Oncology)\b/i] },
  { key: "esmo", shortName: "ESMO", patterns: [/\bESMO\b(?!\s+(?:Asia\b|IO\b|Immuno))/, /European Society for Medical Oncology(?!\s+Asia)/i] },
  { key: "easd", shortName: "EASD", patterns: [/\bEASD\b/, /European Association for the Study of Diabetes/i] },
  { key: "astro", shortName: "ASTRO", patterns: [/\bASTRO\b/, /American Society for Radiation Oncology/i] },
  { key: "wclc", shortName: "WCLC", patterns: [/\bWCLC\b/, /World Conference on Lung Cancer/i] },
  { key: "ims", shortName: "IMS", patterns: [/\bIMS\b/, /International Myeloma Society/i] },
  { key: "esc", shortName: "ESC Congress", patterns: [/\bESC\b/, /European Society of Cardiology/i] },
  { key: "ers", shortName: "ERS Congress", patterns: [/\bERS\b/, /European Respiratory Society/i] },
  // Must stay ABOVE the ASCO entry: its name contains ASCO, and without this a
  // Quality Care Symposium Story would be labelled "ASCO 2026 Update N" and
  // counted with the June annual meeting videos (added 2026-10-17).
  { key: "ascoqcs", shortName: "ASCO Quality Care Symposium", patterns: [/Quality Care Symposium/i] },
  // Added 2026-12-01 with the first NACLC Story. The IASLC/ASCO North America
  // Conference on Lung Cancer is co-hosted by ASCO, so it must stay ABOVE the
  // ASCO entry, and ASCO skips "IASLC/ASCO", so NACLC videos are never labelled
  // or counted as ASCO annual meeting updates.
  { key: "naclc", shortName: "NACLC", patterns: [/\bNACLC\b/, /North America Conference on Lung Cancer/i] },
  // Added 2026-12-19 with the first ASCO GI 2027 previews. The ASCO
  // Gastrointestinal Cancers Symposium must stay ABOVE the ASCO entry, and ASCO
  // skips "ASCO GI", so these videos are numbered as their own series and never
  // labelled or counted as ASCO annual meeting updates.
  { key: "ascogi", shortName: "ASCO GI", patterns: [/\bASCO GI\b/, /Gastrointestinal Cancers Symposium/i] },
  { key: "asco", shortName: "ASCO", patterns: [/(?<!IASLC\/)\bASCO\b(?!\s+GI\b)/, /American Society of Clinical Oncology(?!\s+Gastrointestinal)/i] },
  // Added 2026-10-23 so ACCC National Oncology Conference Stories get an update
  // label, previous-update links and a series playlist.
  { key: "accc", shortName: "ACCC", patterns: [/\bACCC\b/, /Association of (?:Community )?Cancer Care? Centers/i] },
  { key: "aap", shortName: "AAP", patterns: [/\bAAP\b/, /American Academy of Pediatrics/i] },
  { key: "acep", shortName: "ACEP", patterns: [/\bACEP(?:26)?\b/, /American College of Emergency Physicians/i] },
  { key: "hfsa", shortName: "HFSA", patterns: [/\bHFSA\b/, /Heart Failure Society of America/i] },
  { key: "dclung", shortName: "DCLung", patterns: [/\bDCLung\b/i, /D\.?\s?C\.? Lung Cancer/i] },
  { key: "chest", shortName: "CHEST", patterns: [/\bCHEST\b/, /American College of Chest Physicians/i] },
  { key: "idweek", shortName: "IDWeek", patterns: [/\bIDWeek\b/i] },
  { key: "kidneyweek", shortName: "Kidney Week", patterns: [/Kidney\s?Week/i, /American Society of Nephrology/i] },
  { key: "acg", shortName: "ACG", patterns: [/\bACG\b/, /American College of Gastroenterology/i] },
  { key: "aha", shortName: "AHA", patterns: [/\bAHA\b/, /American Heart Association/i] },
  { key: "aao", shortName: "AAO", patterns: [/\bAAO\b/, /American Academy of Ophthalmology/i] },
  { key: "acs", shortName: "ACS Clinical Congress", patterns: [/ACS Clinical Congress/i, /American College of Surgeons/i] },
  { key: "ada", shortName: "ADA", patterns: [/\bADA\b/, /American Diabetes Association/i] },
  { key: "ash", shortName: "ASH", patterns: [/\bASH\b/, /American Society of Hematology/i] },
  { key: "sabcs", shortName: "SABCS", patterns: [/\bSABCS\b/, /San Antonio Breast Cancer Symposium/i] },
  { key: "sitc", shortName: "SITC", patterns: [/\bSITC\b/, /Society for Immunotherapy of Cancer/i] },
  { key: "aasld", shortName: "AASLD", patterns: [/\bAASLD\b/, /The Liver Meeting/i] },
  { key: "obesityweek", shortName: "ObesityWeek", patterns: [/Obesity\s?Week/i] },
  // Added 2026-10-26 for the first CTAD preview, so later CTAD Stories get an
  // update label, previous-update links and a series playlist.
  { key: "ctad", shortName: "CTAD", patterns: [/\bCTAD\b/, /Clinical Trials on Alzheimer.s Disease/i] },
  // Added 2026-11-01 for the first TCT Story, so later TCT Stories get an update
  // label, previous-update links and a series playlist.
  { key: "tct", shortName: "TCT", patterns: [/\bTCT\b/, /Transcatheter Cardiovascular Therapeutics/i] },
  // Added 2026-11-02 after the first CNS Story. A bare "CNS" would also match
  // oncology headlines such as "CNS tumors", so the acronym only counts when a
  // year follows it.
  { key: "cns", shortName: "CNS", patterns: [/\bCNS 20\d{2}\b/, /Congress of Neurological Surgeons/i] },
  { key: "acc", shortName: "ACC", patterns: [/\bACC\b/, /American College of Cardiology/i] },
  { key: "ats", shortName: "ATS", patterns: [/\bATS\b/, /American Thoracic Society/i] },
  // Added 2026-10-14 after UEG Week was skipped by the series playlist step.
  { key: "ueg", shortName: "UEG Week", patterns: [/\bUEG\b/, /United European Gastroenterology/i] },
  // "(?<!NCI-)" keeps the EORTC-NCI-AACR Symposium (ENA, below) from counting as AACR.
  { key: "aacr", shortName: "AACR", patterns: [/(?<!NCI-)\bAACR\b/, /American Association for Cancer Research/i] },
  { key: "eha", shortName: "EHA", patterns: [/\bEHA\b/, /European Hematology Association/i] },
  { key: "eular", shortName: "EULAR", patterns: [/\bEULAR\b/, /European Alliance of Associations for Rheumatology/i] },
  { key: "acr", shortName: "ACR Convergence", patterns: [/\bACR Convergence\b/, /American College of Rheumatology/i] },
  { key: "aan", shortName: "AAN", patterns: [/\bAAN\b/, /American Academy of Neurology/i] },
  { key: "ecco", shortName: "ECCO", patterns: [/\bECCO\b/, /European Crohn.s and Colitis Organi[sz]ation/i] },
  { key: "ddw", shortName: "DDW", patterns: [/\bDDW\b/, /Digestive Disease Week/i] },
  { key: "endo", shortName: "ENDO", patterns: [/\bENDO 20\d{2}\b/, /Endocrine Society/i] },
  // Added 2026-11-08 after the first NANETS Story (Wrap 1), so later NANETS
  // Stories get an update label, previous-update links, a series playlist and
  // a short "NANETS 2026" opening-slide label instead of the full symposium name.
  { key: "nanets", shortName: "NANETS", patterns: [/\bNANETS\b/, /North American Neuroendocrine Tumou?r Society/i] },
  // Added 2026-11-15 after the first SfN Story (shingles, MoCA, CADASIL,
  // LIBRA-REMind) went out unlabelled. The meeting calls itself
  // "Neuroscience 2026", a phrase other headlines can contain, so that form
  // only counts at the start of the topic or label; "SfN" is case-sensitive.
  { key: "sfn", shortName: "SfN", patterns: [/\bSfN\b/, /Society for Neuroscience/i, /^Neuroscience 20\d{2}\b/] },
  // Added 2026-11-15 with the first ISA Story (Preview 1, Montevideo), so later
  // International Symposium on Amyloidosis Stories get an update label,
  // previous-update links and a series playlist. "ISA" is case-sensitive.
  { key: "isa", shortName: "ISA", patterns: [/\bISA\b/, /International (?:Symposium on|Society of) Amyloidosis/i] },
  // Added 2026-11-18 after the first HLTH Story (Noom Band, League AI, Apple
  // study) went out unlabelled, so later HLTH USA Stories get an update label,
  // previous-update links and a series playlist. "HLTH" is case-sensitive.
  { key: "hlth", shortName: "HLTH", patterns: [/\bHLTH\b/] },
  // Added 2026-11-19 after the first CTOS Story (Eftisarc-Neo, ozekibart) went
  // out unlabelled, so later Connective Tissue Oncology Society Stories get an
  // update label, previous-update links and a series playlist. "CTOS" is case-sensitive.
  { key: "ctos", shortName: "CTOS", patterns: [/\bCTOS\b/, /Connective Tissue Oncology Society/i] },
  // Added 2026-11-20 after the first ENA Story (ERAS-0015, Rasonque plus chemo)
  // went out unlabelled, so later EORTC-NCI-AACR Symposium Stories get an update
  // label, previous-update links and a series playlist. "ENA" is case-sensitive.
  { key: "ena", shortName: "ENA", patterns: [/\bENA\b/, /EORTC-NCI-AACR Symposium/i] },
  // Added 2026-11-21 after the first IKCS Story (TiNivo-2, XmAb819) went out
  // unlabelled, so later International Kidney Cancer Symposium Stories get an
  // update label, previous-update links and a series playlist. "IKCS" is case-sensitive.
  { key: "ikcs", shortName: "IKCS", patterns: [/\bIKCS\b/, /International Kidney Cancer Symposium/i] },
  // Added 2026-11-26 after RSNA Previews 1-4 went out unlabelled (titles
  // numbered by hand, no previous-video links), so RSNA Updates get a label,
  // previous-update links and a series playlist. "RSNA" is case-sensitive.
  { key: "rsna", shortName: "RSNA", patterns: [/\bRSNA\b/, /Radiological Society of North America/i] },
  // Added 2026-11-29 after a site audit found AES, SNO, ASCyto and LungO videos
  // missing from conferencehype.com: the public hub only lists meetings this
  // registry knows. Bare "AES"/"SNO" only count with a year after them.
  { key: "aes", shortName: "AES", patterns: [/\bAES 20\d{2}\b/, /American Epilepsy Society/i] },
  { key: "sno", shortName: "SNO", patterns: [/\bSNO 20\d{2}\b/, /Society for Neuro-Oncology/i] },
  { key: "ascyto", shortName: "ASCyto", patterns: [/\bASCyto(?: ?20)?\d{2}\b/, /American Society of Cytopathology/i] },
  { key: "lungo", shortName: "LungO", patterns: [/\bLungO\b/] },
  // Added 2026-12-03 with the first SUO Story (PIVOT-006, SunRISe-1, SURF302),
  // so Society of Urologic Oncology Stories get an update label, previous-update
  // links and a site listing. Bare "SUO" only counts with a year after it, so
  // "AUA/SUO guidelines" in a headline is not the meeting.
  { key: "suo", shortName: "SUO", patterns: [/\bSUO 20\d{2}\b/, /Society of Urologic Oncology/i] },
  // Added 2026-12-21 with the first JPM and Biotech Showcase previews. Both run
  // in San Francisco in the same January week but are separate meetings with
  // separate counts. A bare "JPM" or "J.P. Morgan" is also a bank and an
  // analyst, so JPM only counts with a year or as the conference's full name.
  { key: "biotechshowcase", shortName: "Biotech Showcase", patterns: [/\bBiotech Showcase\b/i] },
  { key: "jpm", shortName: "JPM", patterns: [/\bJPM 20\d{2}\b/, /\bJ\.?\s?P\.? ?Morgan (?:20\d{2} )?Health\s?care Conference/i] },
  // Added 2026-11-25: trending news Stories (picked from X Trending, no meeting).
  // A headline "TRENDING: <rest>" (upper case) joins this series: it keeps the
  // plain "TRENDING:" title with no number (see applyUpdateLabel), and gets
  // previous-video links and a "Trending in Medicine <Year>" playlist. Must stay
  // LAST so a real meeting in the topic always wins. Matched anywhere so a past
  // row's "<meeting_label> <title>" text still counts.
  { key: "trending", shortName: "Trending in Medicine", patterns: [/(?:^|\s)TRENDING:/] }
];

export const TRENDING_KEY = "trending";
export const YEAR_END_KEY = "yearend";

export type MeetingIdentity = { key: string; shortName: string; year: string; displayName: string; patterns: RegExp[] };

function escapeRegExp(value: string) {
  return value.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&");
}

function yearIn(text: string) {
  return text.match(/\b(20\d{2})\b/)?.[1];
}

// Identify the conference a Story is about from its topic (the meeting name),
// falling back to the title. Returns null for a meeting this list does not
// know, in which case no label is added.
export function identifyMeeting(topic: string, title = "", fallbackYear?: string): MeetingIdentity | null {
  for (const text of [topic, title]) {
    const definition = MEETINGS.find((candidate) => candidate.patterns.some((pattern) => pattern.test(text)));
    if (!definition) continue;
    const year = yearIn(topic) ?? yearIn(title) ?? fallbackYear ?? String(new Date().getFullYear());
    return { key: definition.key, shortName: definition.shortName, year, displayName: `${definition.shortName} ${year}`, patterns: definition.patterns };
  }
  return null;
}

// True when a past broadcast's label/title is about this meeting in this year.
// A row that names a different year is never counted.
export function rowMatchesMeeting(text: string, identity: MeetingIdentity) {
  if (!identity.patterns.some((pattern) => pattern.test(text))) return false;
  const years = Array.from(text.matchAll(/\b(20\d{2})\b/g), (match) => match[1]);
  return years.length === 0 || years.includes(identity.year);
}

export function updateLabel(identity: MeetingIdentity, previousVideos: number) {
  return `${identity.displayName} Update ${previousVideos}`;
}

// Drop a leading "ESMO 2026:" / "ESMO 2026 Madrid:" from the headline so the
// label is not repeated ("ESMO 2026 Update 3: ESMO 2026: ...").
export function stripLeadingMeetingName(headline: string, identity: MeetingIdentity) {
  const leading = new RegExp(`^${escapeRegExp(identity.shortName)}\\s+${identity.year}\\b[^:]{0,24}:\\s*`, "i");
  return headline.replace(leading, "").trim();
}

// Operator rule (2026-11-23): a Story made the day a meeting's abstracts go
// online is titled "<Meeting> <Year> ABSTRACTS RELEASED Preview <N>: <trials>"
// instead of "Update <N>", with N = videos already delivered + 1. Write the
// headline as "ABSTRACTS RELEASED: <trials>"; any meeting prefix or Preview
// number in the headline is replaced, because production owns the count.
export function abstractsReleasedPattern(identity: MeetingIdentity) {
  return new RegExp(
    `^(?:${escapeRegExp(identity.shortName)}\\s+${identity.year}\\s+)?ABSTRACTS\\s+RELEASED(?:\\s+Preview\\s+\\d+)?\\s*:\\s*`,
    "i"
  );
}

export function abstractsReleasedLabel(identity: MeetingIdentity, previousVideos: number) {
  return `${identity.displayName} ABSTRACTS RELEASED Preview ${previousVideos + 1}`;
}

// Operator rule (2026-11-25): a Story that covers one disease's abstracts is
// titled "<Meeting> <Year> <Disease> ABSTRACTS Update <N>: <rest>", e.g.
// "ASH 2026 AML ABSTRACTS Update 11: ...". N stays the ordinary update count.
// Write the headline as "<Disease> ABSTRACTS: <rest>"; a meeting prefix or
// Update number in the headline is replaced. "ABSTRACTS" must be upper case,
// so an ordinary headline that happens to say "abstracts" is left alone.
// Up to four disease words, e.g. "Multiple Myeloma" or "Triple-Negative Breast Cancer".
export function diseaseAbstractsPattern(identity: MeetingIdentity) {
  return new RegExp(
    `^(?:${escapeRegExp(identity.shortName)}\\s+${identity.year}\\s+)?((?:[A-Z0-9][\\w'+/-]*\\s+){1,4})ABSTRACTS(?!\\s+RELEASED)(?:\\s+Update\\s+\\d+)?\\s*:\\s*`
  );
}

export function diseaseAbstractsLabel(identity: MeetingIdentity, disease: string, previousVideos: number) {
  const base = `${identity.displayName} ${disease.trim()} ABSTRACTS`;
  return previousVideos < 1 ? base : `${base} Update ${previousVideos}`;
}

// Operator rule (2026-12-07): a Story on a meeting's late-breaking abstracts
// is titled "<Meeting> <Year> Late Breaking Abstract Update <N>: <rest>",
// e.g. "ASH 2026 Late Breaking Abstract Update 36: ...". N stays the ordinary
// update count. Write the headline as "Late Breaking Abstract: <rest>"
// (hyphen optional, any case); a meeting prefix or Update number in the
// headline is replaced.
export function lateBreakingPattern(identity: MeetingIdentity) {
  return new RegExp(
    `^(?:${escapeRegExp(identity.shortName)}\\s+${identity.year}\\s+)?Late[- ]Breaking\\s+Abstracts?(?:\\s+Update\\s+\\d+)?\\s*:\\s*`,
    "i"
  );
}

export function lateBreakingLabel(identity: MeetingIdentity, previousVideos: number) {
  const base = `${identity.displayName} Late Breaking Abstract`;
  return previousVideos < 1 ? base : `${base} Update ${previousVideos}`;
}

// Operator rule (2026-12-07): a Story on a meeting's plenary presentations is
// titled "<Meeting> <Year> Plenary Session Update <N>: <rest>". Write the
// headline as "Plenary: <rest>", "Plenary Session: <rest>" or "Plenary
// Papers: <rest>" (any case); a meeting prefix or Update number is replaced.
// Only a headline that starts this way counts, not one that mentions a plenary.
export function plenaryPattern(identity: MeetingIdentity) {
  return new RegExp(
    `^(?:${escapeRegExp(identity.shortName)}\\s+${identity.year}\\s+)?Plenary(?:\\s+(?:Session|Papers?|Presentations?))?(?:\\s+Update\\s+\\d+)?\\s*:\\s*`,
    "i"
  );
}

export function plenaryLabel(identity: MeetingIdentity, previousVideos: number) {
  const base = `${identity.displayName} Plenary Session`;
  return previousVideos < 1 ? base : `${base} Update ${previousVideos}`;
}

// Operator rule (2026-12-08): a Story published while its meeting is running
// carries "LIVE" right after the meeting name, e.g.
//   "SABCS 2026 LIVE Update 15: ..." or "ASH 2026 LIVE Late Breaking Abstract Update 42: ...".
// Dates are the in-person meeting days in the meeting's own time zone. Add
// every covered meeting here (and to docs/process/covered-meetings.json) when
// its first video ships; a meeting with no entry is never labelled LIVE.
export const MEETING_DATES: Record<string, { start: string; end: string; timeZone: string }> = {
  "aes:2026": { start: "2026-12-04", end: "2026-12-08", timeZone: "America/Denver" },
  "sabcs:2026": { start: "2026-12-08", end: "2026-12-11", timeZone: "America/Chicago" },
  "ash:2026": { start: "2026-12-12", end: "2026-12-15", timeZone: "America/Chicago" },
  "esmoio:2026": { start: "2026-12-14", end: "2026-12-16", timeZone: "Europe/London" },
  "biotechshowcase:2027": { start: "2027-01-11", end: "2027-01-13", timeZone: "America/Los_Angeles" },
  "jpm:2027": { start: "2027-01-11", end: "2027-01-14", timeZone: "America/Los_Angeles" },
  "ascogi:2027": { start: "2027-01-21", end: "2027-01-23", timeZone: "America/Los_Angeles" }
};

export function isMeetingLive(identity: MeetingIdentity, now: Date = new Date()) {
  const dates = MEETING_DATES[`${identity.key}:${identity.year}`];
  if (!dates) return false;
  // en-CA formats as YYYY-MM-DD, so the local meeting day compares as a string.
  const localDay = new Intl.DateTimeFormat("en-CA", { timeZone: dates.timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  return localDay >= dates.start && localDay <= dates.end;
}

function fitTitle(label: string, rest: string) {
  const full = `${label}: ${rest}`;
  if (full.length > STORY_TITLE_LIMIT) {
    const room = STORY_TITLE_LIMIT - label.length - 2;
    throw new Error(
      `With the "${label}" label this title would be ${full.length} characters and YouTube allows ${STORY_TITLE_LIMIT}. Shorten the headline to ${room} characters or fewer.`
    );
  }
  return full;
}

export function applyUpdateLabel(headline: string, meeting: MeetingIdentity, previousVideos: number, live = false) {
  if (meeting.key === YEAR_END_KEY) {
    return /^[^:]*\bYear-End Review\b/i.test(headline) ? headline : fitTitle(meeting.displayName, headline);
  }
  if (meeting.key === TRENDING_KEY) {
    const rest = headline.replace(/^.*?TRENDING:\s*/, "").trim();
    return fitTitle("TRENDING", rest);
  }
  // Patterns key off shortName and year, so only the printed name gains LIVE.
  const identity = live ? { ...meeting, displayName: `${meeting.displayName} LIVE` } : meeting;
  const abstracts = abstractsReleasedPattern(identity);
  if (abstracts.test(headline)) {
    return fitTitle(abstractsReleasedLabel(identity, previousVideos), headline.replace(abstracts, "").trim());
  }
  const lateBreaking = lateBreakingPattern(identity);
  if (lateBreaking.test(headline)) {
    return fitTitle(lateBreakingLabel(identity, previousVideos), headline.replace(lateBreaking, "").trim());
  }
  const plenary = plenaryPattern(identity);
  if (plenary.test(headline)) {
    return fitTitle(plenaryLabel(identity, previousVideos), headline.replace(plenary, "").trim());
  }
  const disease = headline.match(diseaseAbstractsPattern(identity));
  if (disease) {
    return fitTitle(diseaseAbstractsLabel(identity, disease[1], previousVideos), headline.slice(disease[0].length).trim());
  }
  if (previousVideos < 1) return live ? fitTitle(identity.displayName, stripLeadingMeetingName(headline, identity)) : headline;
  const label = updateLabel(identity, previousVideos);
  if (new RegExp(`^${escapeRegExp(label)}\\b`, "i").test(headline)) return headline;
  return fitTitle(label, stripLeadingMeetingName(headline, identity));
}

export type PreviousUpdate = { title: string; url: string; publishedAt: string };

// Delivered videos only: a failed, planned, or still-rendering broadcast has
// not produced a video yet.
async function fetchDeliveredRows(supabase: ReturnType<typeof createAdminClient>, identity: MeetingIdentity) {
  const { data, error } = await supabase
    .from("meeting_watch_broadcasts")
    .select("meeting_label,title,status,youtube_url,youtube_video_id,created_at")
    .in("status", ["verified", "uploaded"])
    .limit(5000);
  if (error) throw new Error(`Could not count earlier videos for ${identity.displayName}: ${error.message}`);
  type Row = { meeting_label: string | null; title: string | null; youtube_url: string | null; youtube_video_id: string | null; created_at: string | null };
  return ((data ?? []) as Row[]).filter((row) => rowMatchesMeeting(`${row.meeting_label ?? ""} ${row.title ?? ""}`, identity));
}

export async function countPreviousMeetingVideos(
  supabase: ReturnType<typeof createAdminClient>,
  identity: MeetingIdentity
) {
  return (await fetchDeliveredRows(supabase, identity)).length;
}

// Oldest first, for building the series playlist in publication order.
export async function listDeliveredVideoIdsOldestFirst(
  supabase: ReturnType<typeof createAdminClient>,
  identity: MeetingIdentity
) {
  const rows = await fetchDeliveredRows(supabase, identity);
  return rows
    .filter((row) => row.youtube_video_id)
    .sort((a, b) => String(a.created_at ?? "").localeCompare(String(b.created_at ?? "")))
    .map((row) => row.youtube_video_id as string);
}

// Most recent first. Only videos with a public URL can be linked.
export async function listPreviousMeetingVideos(
  supabase: ReturnType<typeof createAdminClient>,
  identity: MeetingIdentity,
  limit = 5
): Promise<PreviousUpdate[]> {
  const rows = await fetchDeliveredRows(supabase, identity);
  return rows
    .filter((row) => row.youtube_url && row.title)
    .sort((a, b) => String(b.created_at ?? "").localeCompare(String(a.created_at ?? "")))
    .slice(0, limit)
    .map((row) => ({ title: row.title as string, url: row.youtube_url as string, publishedAt: String(row.created_at ?? "") }));
}

// The block stored at the end of the broadcast description, read back at render
// time so the YouTube description can link the earlier updates.
const PREVIOUS_UPDATES_HEADER = "Previous updates:";
export function formatPreviousUpdatesBlock(updates: PreviousUpdate[]) {
  if (updates.length === 0) return [] as string[];
  return [PREVIOUS_UPDATES_HEADER, ...updates.map((update) => `- ${update.title}: ${update.url}`)];
}

export function extractPreviousUpdates(description: string): { title: string; url: string }[] {
  const lines = description.replace(/\r\n/g, "\n").split("\n");
  const headerIndex = lines.findIndex((line) => line.trim() === PREVIOUS_UPDATES_HEADER);
  if (headerIndex < 0) return [];
  const updates: { title: string; url: string }[] = [];
  for (const line of lines.slice(headerIndex + 1)) {
    const match = line.match(/^-\s+(.+):\s+(https?:\/\/\S+)\s*$/);
    if (!match) break;
    updates.push({ title: match[1].trim(), url: match[2] });
  }
  return updates;
}

export async function resolveStoryTitle(
  supabase: ReturnType<typeof createAdminClient>,
  story: { title: string; topic: string; startsAt?: string }
) {
  const fallbackYear = story.startsAt ? String(new Date(story.startsAt).getFullYear()) : undefined;
  const identity = identifyMeeting(story.topic, story.title, fallbackYear);
  if (!identity) {
    return { title: story.title, baseTitle: story.title, updateNumber: 0, meeting: null as string | null, previousUpdates: [] as PreviousUpdate[] };
  }
  const rows = await fetchDeliveredRows(supabase, identity);
  const previousVideos = rows.length;
  const previousUpdates = rows
    .filter((row) => row.youtube_url && row.title)
    .sort((a, b) => String(b.created_at ?? "").localeCompare(String(a.created_at ?? "")))
    .slice(0, 5)
    .map((row) => ({ title: row.title as string, url: row.youtube_url as string, publishedAt: String(row.created_at ?? "") }));
  return {
    title: applyUpdateLabel(story.title, identity, previousVideos, isMeetingLive(identity)),
    baseTitle: story.title,
    updateNumber: previousVideos,
    meeting: identity.displayName as string | null,
    previousUpdates
  };
}

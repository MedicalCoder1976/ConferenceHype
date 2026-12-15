// Pure ordering + day-allocation logic for the Hematology marathon broadcast playlist.
// Kept free of network and filesystem access so verify-playlist.ts can test
// it with fixtures.

export type ChannelVideo = {
  videoId: string;
  title: string;
  publishedAt: string;
  durationSeconds: number;
  privacyStatus: string;
  uploadStatus: string;
  liveBroadcastContent: string;
  defaultAudioLanguage?: string;
};

export type PlaylistItem = {
  order: number;
  video_id: string;
  url: string;
  title: string;
  published_at: string;
  duration_seconds: number;
  /** "ash" = ASH/hematology meeting coverage, "hematology" = topic match, "general" = everything else */
  group: "ash" | "hematology" | "general";
};

export type PlaylistDay = {
  date: string;
  label: string;
  /** Sum of the videos' durations; the stream pads the rest with the fallback loop. */
  program_seconds: number;
  /** True when every catalog video had already aired and this day replays from the top. */
  includes_reruns: boolean;
  items: PlaylistItem[];
};

// Dec 11 (Friday) was added as an extra lead-in day before the meeting opens.
export const MEETING_DAYS = ["2026-12-11", "2026-12-12", "2026-12-13", "2026-12-14", "2026-12-15"];
export const BLOCK_SECONDS = 3 * 60 * 60;
/** Shorter than this is treated as a Short / promo and left out. */
export const MIN_VIDEO_SECONDS = 60;

const ASH_PATTERN = /\bASH\b|American Society of Hematology/i;
const HEMATOLOGY_PATTERN =
  /hematolog|haematolog|leuk[ae]mia|lymphoma|myeloma|\bAML\b|\bALL\b|\bCLL\b|\bCML\b|\bMDS\b|myelodysplastic|myeloproliferative|sickle|thalass|hemophilia|haemophilia|thrombo|anemia|anaemia|\bCAR[- ]?T\b|transplant|\bBMT\b|\bGVHD\b|bispecific|\bEHA\b|\bITP\b|\bTTP\b|venetoclax|BTK/i;

export function groupFor(title: string): PlaylistItem["group"] {
  if (ASH_PATTERN.test(title)) return "ash";
  if (HEMATOLOGY_PATTERN.test(title)) return "hematology";
  return "general";
}

const GROUP_RANK: Record<PlaylistItem["group"], number> = { ash: 0, hematology: 1, general: 2 };

/** ISO-8601 YouTube duration (PT1H2M3S, P1DT2H) to seconds. */
export function parseIsoDuration(value: string): number {
  const match = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(value ?? "");
  if (!match) return 0;
  const [, d, h, m, s] = match.map((part) => Number(part ?? 0));
  return d * 86400 + h * 3600 + m * 60 + s;
}

/**
 * Keeps public, fully processed, non-live English (or unlabelled) uploads,
 * then orders them: ASH coverage, then other hematology, then everything
 * else; newest first inside each group. Localized dubs are left out so the
 * marathon does not air the same story twice in another language.
 */
export function orderCatalog(videos: ChannelVideo[]): PlaylistItem[] {
  const seen = new Set<string>();
  return videos
    .filter((video) => {
      if (seen.has(video.videoId)) return false;
      seen.add(video.videoId);
      if (video.privacyStatus !== "public") return false;
      if (video.uploadStatus !== "processed") return false;
      if (video.liveBroadcastContent !== "none") return false;
      if (video.durationSeconds < MIN_VIDEO_SECONDS || video.durationSeconds > BLOCK_SECONDS) return false;
      const lang = (video.defaultAudioLanguage ?? "").toLowerCase();
      return lang === "" || lang.startsWith("en") || lang === "zxx";
    })
    .map((video) => ({ video, group: groupFor(video.title) }))
    .sort(
      (a, b) =>
        GROUP_RANK[a.group] - GROUP_RANK[b.group] ||
        Date.parse(b.video.publishedAt) - Date.parse(a.video.publishedAt) ||
        a.video.videoId.localeCompare(b.video.videoId)
    )
    .map(({ video, group }, index) => ({
      order: index + 1,
      video_id: video.videoId,
      url: `https://www.youtube.com/watch?v=${video.videoId}`,
      title: video.title,
      published_at: video.publishedAt,
      duration_seconds: video.durationSeconds,
      group
    }));
}

/**
 * Walks the ordered catalog and fills each 3-hour day with whole videos.
 * A video that does not fit the time left today is held for the next day
 * (shorter ones behind it may still fill today's gap), so nothing is cut
 * mid-story and no video repeats until the whole catalog has aired.
 */
export function allocateDays(catalog: PlaylistItem[], days = MEETING_DAYS): PlaylistDay[] {
  let queue = [...catalog];
  let rerunPool: PlaylistItem[] = [];
  return days.map((date, dayIndex) => {
    const items: PlaylistItem[] = [];
    let used = 0;
    let includesReruns = false;
    const take = (pool: PlaylistItem[]) => {
      const held: PlaylistItem[] = [];
      for (const item of pool) {
        if (used + item.duration_seconds <= BLOCK_SECONDS && !items.some((i) => i.video_id === item.video_id)) {
          items.push(item);
          used += item.duration_seconds;
        } else {
          held.push(item);
        }
      }
      return held;
    };
    queue = take(queue);
    if (queue.length === 0 && used < BLOCK_SECONDS - 15 * 60 && catalog.length > 0) {
      // Catalog exhausted: replay from the top, oldest-aired first.
      if (rerunPool.length === 0) rerunPool = [...catalog];
      const before = items.length;
      rerunPool = take(rerunPool);
      includesReruns = items.length > before;
    }
    return {
      date,
      label: `Hematology Marathon Broadcast Day ${dayIndex + 1}`,
      program_seconds: used,
      includes_reruns: includesReruns,
      items: items.map((item, i) => ({ ...item, order: i + 1 }))
    };
  });
}

/**
 * ASH 2026 opened Sat Dec 12 (00:00 New Orleans = 06:00 UTC). ASH videos
 * published before then are previews: their slides carry pre-meeting dates
 * ("November 30, 2026") and their narration is in preview tense ("to be
 * presented on..."). Muse (Dec 14) watched them air on Day 4 as if new.
 */
export const MEETING_START_ISO = "2026-12-12T06:00:00Z";
/** This meeting's own coverage only: an "ASH 2025 Highlights" recap is not a preview. */
const PREVIEW_ERA_TITLE = new RegExp(`\\bASH ${MEETING_START_ISO.slice(0, 4)}\\b`, "i");

export type LineupFilter = {
  /** Air date of the block (YYYY-MM-DD). Previews are dropped from the meeting's first day on. */
  date: string;
  meetingStartIso?: string;
  /** Hematology-only blocks: titles must match this (case-insensitive) ... */
  includeRegex?: string;
  /** ... and must not match this. */
  excludeRegex?: string;
};

export function normalizedTitle(title: string) {
  return title.toLowerCase().replace(/\(replay\)/g, "").replace(/[^a-z0-9]+/g, " ").trim();
}

/**
 * What a block may air: no video twice (by id or by title -- the channel has
 * several uploads named "JOURNAL CLUB | Hematologists | Blood: Chronic
 * Lymphocytic Leukemia"), no pre-meeting previews once the meeting is on, and
 * on hematology-only days nothing outside hematology (a SABCS breast-surgery
 * update and a CTAD Alzheimer's update were listed in the Day 4 morning).
 */
export function cleanLineup<T extends { video_id: string; title: string; published_at?: string }>(items: T[], filter: LineupFilter): T[] {
  const start = filter.meetingStartIso ?? MEETING_START_ISO;
  const meetingOn = filter.date >= start.slice(0, 10);
  const include = filter.includeRegex ? new RegExp(filter.includeRegex, "i") : null;
  const exclude = filter.excludeRegex ? new RegExp(filter.excludeRegex, "i") : null;
  const ids = new Set<string>();
  const titles = new Set<string>();
  return items.filter((item) => {
    const key = normalizedTitle(item.title);
    if (ids.has(item.video_id) || titles.has(key)) return false;
    if (meetingOn && PREVIEW_ERA_TITLE.test(item.title) && item.published_at && Date.parse(item.published_at) < Date.parse(start)) return false;
    if (include && !include.test(item.title)) return false;
    if (exclude && exclude.test(item.title)) return false;
    ids.add(item.video_id);
    titles.add(key);
    return true;
  });
}

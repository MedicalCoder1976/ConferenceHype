// What the ConferenceHype YouTube channel is showing right now, for /live.
//
// /live used to trust stream_state, which only the old in-app hourly station
// writes. The ASH/SABCS marathons stream from GitHub Actions and never touch
// it, so during ASH 2026 (Dec 14) /live still embedded a July 21 GI video.
// This asks YouTube itself, with no API key or quota:
//   1. https://www.youtube.com/channel/<id>/live -- while a stream is on air
//      its canonical link is that stream's watch URL and the player data says
//      "isLive":true.
//   2. Otherwise the channel's public uploads feed (videos.xml): newest
//      published video that is not a marathon event (those entries can be
//      scheduled-but-not-started streams).
// Both are cached for 2 minutes. Any failure returns null and /live falls
// back to its old behaviour.
export const CONFERENCEHYPE_CHANNEL_ID =
  process.env.NEXT_PUBLIC_YOUTUBE_CHANNEL_ID ?? "UCp9ihETXF_55sQIB-vDLvcA";

export type ChannelNow = {
  videoId: string;
  title?: string;
  live: boolean;
  publishedAt?: string;
};

const REVALIDATE_SECONDS = 120;
const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;

/** Parses the channel /live page. Exported for scripts/verify-channel-now.ts. */
export function parseChannelLivePage(html: string): ChannelNow | null {
  const canonical = html.match(/<link rel="canonical" href="https:\/\/www\.youtube\.com\/watch\?v=([A-Za-z0-9_-]{11})"/)?.[1];
  const at = html.indexOf('"videoDetails":{"videoId"');
  const details = at >= 0 ? html.slice(at, at + 3_000) : "";
  // Signal 1: the player's videoDetails says "isLive":true (only while on air;
  // a scheduled stream has videoDetails too, without it).
  const playerLive = /"isLive":true/.test(details);
  // Signal 2: the watch-page view counter reads "N watching now" and carries
  // "isLive":true. A scheduled stream reads "N waiting" instead. YouTube sends
  // some servers (Vercel's) a player without isLive, but this counter stays.
  const counterLive = /"videoViewCountRenderer":\{"viewCount":\{(?:"runs":\[\{"text":"[^"]*watching[^"]*"\}\]|"simpleText":"[^"]*watching[^"]*")\},"isLive":true/.test(html);
  if (!playerLive && !counterLive) return null;
  const videoId = details.match(/"videoId":"([A-Za-z0-9_-]{11})"/)?.[1] ?? canonical;
  if (!videoId) return null;
  const title =
    details.match(/"title":"((?:[^"\\]|\\.)*)"/)?.[1] ??
    html.match(/<meta name="title" content="([^"]*)"/)?.[1];
  return { videoId, title: title ? decodeJsonString(decodeXml(title)) : undefined, live: true };
}

/** Short summary of a /live page for the hidden diagnostic on /live. */
export function describeLivePage(html: string) {
  const status = html.match(/"playabilityStatus":\{"status":"([A-Z_]+)"/)?.[1] ?? "none";
  return `status=${status} details=${html.includes('"videoDetails":{"videoId"')} watching=${/watching now/.test(html)} waiting=${/\d+ waiting/.test(html)} len=${html.length}`;
}

/** Parses the uploads feed; skips marathon events, which may not have started. */
export function parseChannelFeed(xml: string): ChannelNow | null {
  const entries = [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].map((match) => {
    const body = match[1];
    return {
      videoId: body.match(/<yt:videoId>([^<]+)<\/yt:videoId>/)?.[1] ?? "",
      title: decodeXml(body.match(/<title>([^<]*)<\/title>/)?.[1] ?? ""),
      publishedAt: body.match(/<published>([^<]+)<\/published>/)?.[1] ?? ""
    };
  });
  const latest = entries
    .filter((entry) => VIDEO_ID.test(entry.videoId) && !/Marathon Broadcast/i.test(entry.title))
    .sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt))[0];
  return latest ? { ...latest, live: false } : null;
}

/** What the last /live lookup saw, shown in a hidden attribute on /live. */
export type ChannelNowProbe = { result: ChannelNow | null; note: string };

async function fetchText(url: string) {
  const response = await fetch(url, {
    next: { revalidate: REVALIDATE_SECONDS },
    signal: AbortSignal.timeout(8_000),
    headers: { "Accept-Language": "en-US,en;q=0.9" }
  });
  if (!response.ok) throw new Error(`status ${response.status}`);
  return { text: await response.text(), finalUrl: response.url };
}

// Each marathon block commits grok/x-posts/<ET date>/<block>.json to this
// public repo ~2 h before it starts, with its YouTube link and exact window.
// YouTube serves Vercel a sign-in page for /live, so this is the reliable
// "what is on air" source. Read from GitHub so it needs no redeploy.
const MARATHON_LINKS_BASE =
  process.env.MARATHON_LINKS_BASE_URL ??
  "https://raw.githubusercontent.com/MedicalCoder1976/ConferenceHype/main/grok/x-posts";
const MARATHON_BLOCKS = [
  "morning", "afternoon", "evening-1", "evening-2", "program-1", "program-2",
  // Oncology marathon (Dec 16-18 2026): oncology-<ET start hour>
  ...["00", "03", "06", "09", "12", "15", "18", "21"].map((hour) => `oncology-${hour}`)
];

type MarathonLinks = {
  event_title?: string;
  starts_at_utc?: string;
  ends_at_utc?: string;
  youtube_watch_url?: string | null;
};

function easternDate(ms: number) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(ms));
}

/** Picks the block on air at `nowMs`. Exported for scripts/verify-muse-fixes.ts. */
export function pickOnAirBlock(blocks: MarathonLinks[], nowMs: number): ChannelNow | null {
  for (const block of blocks) {
    const start = Date.parse(block.starts_at_utc ?? "");
    const end = Date.parse(block.ends_at_utc ?? "");
    const videoId = block.youtube_watch_url?.match(/[?&]v=([A-Za-z0-9_-]{11})/)?.[1];
    if (!videoId || !(start <= nowMs && nowMs < end)) continue;
    return { videoId, title: block.event_title?.replace(/\s*\|\s*ConferenceHype\s*$/, ""), live: true };
  }
  return null;
}

export async function getMarathonOnAir(nowMs = Date.now()): Promise<ChannelNow | null> {
  const dates = [...new Set([easternDate(nowMs), easternDate(nowMs - 86_400_000)])];
  const urls = dates.flatMap((date) => MARATHON_BLOCKS.map((block) => `${MARATHON_LINKS_BASE}/${date}/${block}.json`));
  const blocks = await Promise.all(
    urls.map(async (url) => {
      try {
        const response = await fetch(url, { next: { revalidate: 60 }, signal: AbortSignal.timeout(4_000) });
        return response.ok ? ((await response.json()) as MarathonLinks) : null;
      } catch {
        return null;
      }
    })
  );
  return pickOnAirBlock(blocks.filter((block): block is MarathonLinks => block !== null), nowMs);
}

export async function probeChannelNow(channelId = CONFERENCEHYPE_CHANNEL_ID): Promise<ChannelNowProbe> {
  let note = "";
  const marathon = await getMarathonOnAir();
  if (marathon) return { result: marathon, note: "marathon-links" };
  try {
    const { text, finalUrl } = await fetchText(`https://www.youtube.com/channel/${channelId}/live`);
    const live = parseChannelLivePage(text);
    if (live) return { result: live, note: "live-page" };
    note = `live-page:none host=${new URL(finalUrl).host} ${describeLivePage(text)}`;
  } catch (error) {
    note = `live-page:error ${error instanceof Error ? error.message : "unknown"}`;
  }
  try {
    const { text } = await fetchText(`https://www.youtube.com/feeds/videos.xml?channel_id=${channelId}`);
    const latest = parseChannelFeed(text);
    return { result: latest, note: `${note}; feed:${latest ? "ok" : "none"}` };
  } catch (error) {
    return { result: null, note: `${note}; feed:error ${error instanceof Error ? error.message : "unknown"}` };
  }
}

export async function getChannelNow(channelId = CONFERENCEHYPE_CHANNEL_ID): Promise<ChannelNow | null> {
  return (await probeChannelNow(channelId)).result;
}

function decodeXml(value: string) {
  return value
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

function decodeJsonString(value: string) {
  try {
    return JSON.parse(`"${value}"`) as string;
  } catch {
    return value;
  }
}

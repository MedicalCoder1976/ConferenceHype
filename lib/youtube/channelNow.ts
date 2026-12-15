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
  if (!canonical) return null;
  // "isLive":true appears in videoDetails only while the stream is on air;
  // a scheduled (upcoming) stream also gets a watch canonical, so require it.
  const details = html.slice(html.indexOf('"videoDetails"'));
  const live = html.includes('"videoDetails"') && /"isLive":true/.test(details.slice(0, 20_000));
  if (!live) return null;
  const title = details.match(/"title":"((?:[^"\\]|\\.)*)"/)?.[1];
  return { videoId: canonical, title: title ? decodeJsonString(title) : undefined, live: true };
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

async function fetchText(url: string) {
  const response = await fetch(url, { next: { revalidate: REVALIDATE_SECONDS }, signal: AbortSignal.timeout(5_000) });
  if (!response.ok) throw new Error(`${url} -> ${response.status}`);
  return response.text();
}

export async function getChannelNow(channelId = CONFERENCEHYPE_CHANNEL_ID): Promise<ChannelNow | null> {
  try {
    const live = parseChannelLivePage(await fetchText(`https://www.youtube.com/channel/${channelId}/live`));
    if (live) return live;
  } catch {
    // fall through to the feed
  }
  try {
    return parseChannelFeed(await fetchText(`https://www.youtube.com/feeds/videos.xml?channel_id=${channelId}`));
  } catch {
    return null;
  }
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

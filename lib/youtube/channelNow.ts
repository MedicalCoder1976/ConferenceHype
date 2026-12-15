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
  const at = html.indexOf('"videoDetails"');
  if (at < 0) return null;
  // "isLive":true appears in videoDetails only while the stream is on air;
  // a scheduled (upcoming) stream also has videoDetails, so require it.
  const details = html.slice(at, at + 20_000);
  if (!/"isLive":true/.test(details)) return null;
  // Prefer videoDetails' own id; the canonical link is not always served.
  const videoId =
    details.match(/"videoId":"([A-Za-z0-9_-]{11})"/)?.[1] ??
    html.match(/<link rel="canonical" href="https:\/\/www\.youtube\.com\/watch\?v=([A-Za-z0-9_-]{11})"/)?.[1];
  if (!videoId) return null;
  const title = details.match(/"title":"((?:[^"\\]|\\.)*)"/)?.[1];
  return { videoId, title: title ? decodeJsonString(title) : undefined, live: true };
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

export async function probeChannelNow(channelId = CONFERENCEHYPE_CHANNEL_ID): Promise<ChannelNowProbe> {
  let note = "";
  try {
    const { text, finalUrl } = await fetchText(`https://www.youtube.com/channel/${channelId}/live`);
    const live = parseChannelLivePage(text);
    if (live) return { result: live, note: "live-page" };
    note = `live-page:none host=${new URL(finalUrl).host} len=${text.length} details=${text.includes('"videoDetails"')} isLive=${text.includes('"isLive":true')}`;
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

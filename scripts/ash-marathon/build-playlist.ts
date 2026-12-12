// Builds content/broadcasts/ash-2026-marathon/playlist.json: every public
// ConferenceHype upload, ordered (ASH coverage, then hematology, then the
// rest, newest first) and split into one 3-hour block per ASH meeting day.
//
// Runs in GitHub Actions (.github/workflows/ash-marathon-playlist.yml) with
// the channel's existing YouTube OAuth secrets.
//
// Env: YOUTUBE_OAUTH_CLIENT_ID / _SECRET / _REFRESH_TOKEN (required)
//      PLAYLIST_PATH      output path override
import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { AIR_SCHEDULE } from "./blocks";
import { allocateDays, BLOCK_SECONDS, MEETING_DAYS, orderCatalog, parseIsoDuration, type ChannelVideo } from "./schedule";

const API = "https://www.googleapis.com/youtube/v3";
const OUTPUT = process.env.PLAYLIST_PATH ?? "content/broadcasts/ash-2026-marathon/playlist.json";

async function accessToken() {
  const { YOUTUBE_OAUTH_CLIENT_ID, YOUTUBE_OAUTH_CLIENT_SECRET, YOUTUBE_OAUTH_REFRESH_TOKEN } = process.env;
  if (!YOUTUBE_OAUTH_CLIENT_ID || !YOUTUBE_OAUTH_CLIENT_SECRET || !YOUTUBE_OAUTH_REFRESH_TOKEN) {
    throw new Error("YouTube OAuth secrets are not configured.");
  }
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: YOUTUBE_OAUTH_CLIENT_ID,
      client_secret: YOUTUBE_OAUTH_CLIENT_SECRET,
      refresh_token: YOUTUBE_OAUTH_REFRESH_TOKEN,
      grant_type: "refresh_token"
    })
  });
  if (!response.ok) throw new Error(`YouTube OAuth refresh failed: ${response.status} ${await response.text()}`);
  return ((await response.json()) as { access_token: string }).access_token;
}

async function youtube<T>(token: string, path: string): Promise<T> {
  const response = await fetch(`${API}${path}`, { headers: { Authorization: `Bearer ${token}` } });
  if (!response.ok) throw new Error(`YouTube ${path.split("?")[0]} failed: ${response.status} ${(await response.text()).slice(0, 300)}`);
  return (await response.json()) as T;
}

async function listChannelVideos(token: string) {
  const channels = await youtube<{ items?: { id: string; snippet?: { title?: string }; contentDetails?: { relatedPlaylists?: { uploads?: string } } }[] }>(
    token,
    "/channels?part=snippet,contentDetails&mine=true"
  );
  const channel = channels.items?.[0];
  const uploads = channel?.contentDetails?.relatedPlaylists?.uploads;
  if (!channel || !uploads) throw new Error("Could not find the authorized channel's uploads playlist.");

  const ids: string[] = [];
  let pageToken = "";
  for (let page = 0; page < 200; page += 1) {
    const data = await youtube<{ items?: { contentDetails?: { videoId?: string } }[]; nextPageToken?: string }>(
      token,
      `/playlistItems?part=contentDetails&playlistId=${encodeURIComponent(uploads)}&maxResults=50${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ""}`
    );
    for (const item of data.items ?? []) if (item.contentDetails?.videoId) ids.push(item.contentDetails.videoId);
    if (!data.nextPageToken) break;
    pageToken = data.nextPageToken;
  }

  const videos: ChannelVideo[] = [];
  for (let i = 0; i < ids.length; i += 50) {
    const batch = ids.slice(i, i + 50).join(",");
    const data = await youtube<{
      items?: {
        id: string;
        snippet?: { title?: string; publishedAt?: string; liveBroadcastContent?: string; defaultAudioLanguage?: string };
        contentDetails?: { duration?: string };
        status?: { privacyStatus?: string; uploadStatus?: string };
      }[];
    }>(token, `/videos?part=snippet,contentDetails,status&id=${batch}&maxResults=50`);
    for (const item of data.items ?? []) {
      videos.push({
        videoId: item.id,
        title: item.snippet?.title ?? "",
        publishedAt: item.snippet?.publishedAt ?? "",
        durationSeconds: parseIsoDuration(item.contentDetails?.duration ?? ""),
        privacyStatus: item.status?.privacyStatus ?? "",
        uploadStatus: item.status?.uploadStatus ?? "",
        liveBroadcastContent: item.snippet?.liveBroadcastContent ?? "none",
        defaultAudioLanguage: item.snippet?.defaultAudioLanguage
      });
    }
  }
  return { channelId: channel.id, channelTitle: channel.snippet?.title ?? "", uploadsFound: ids.length, videos };
}

// `newest-ash OUT SECONDS [FALLBACK_PLAYLIST FALLBACK_DAY]`: writes a one-day
// playlist ({ days: [{ date: "lineup", items }] }) of the channel's newest ASH
// uploads, newest first, filling SECONDS with whole videos. Used at prep time
// so a block can air uploads newer than the committed playlist. If the API
// fails, it copies FALLBACK_DAY from FALLBACK_PLAYLIST instead.
async function newestAsh(out: string, seconds: number, fallbackPath?: string, fallbackDay?: string) {
  let items: { duration_seconds: number; group: string }[] = [];
  try {
    const { videos } = await listChannelVideos(await accessToken());
    const ash = orderCatalog(videos).filter((item) => item.group === "ash");
    let total = 0;
    for (const item of ash) {
      if (total >= seconds) break;
      if (total + item.duration_seconds > seconds + 600) continue;
      items.push(item);
      total += item.duration_seconds;
    }
    console.log(`Newest ASH lineup: ${items.length} videos, ${(total / 60).toFixed(1)} min`);
  } catch (error) {
    console.log(`::warning::Could not list the channel's uploads (${(error as Error).message.slice(0, 200)}); using ${fallbackDay} from ${fallbackPath}.`);
  }
  if (items.length === 0 && fallbackPath && fallbackDay) {
    const { readFile } = await import("node:fs/promises");
    const playlist = JSON.parse(await readFile(fallbackPath, "utf8")) as { days: { date: string; items: typeof items }[] };
    items = playlist.days.find((day) => day.date === fallbackDay)?.items ?? [];
  }
  if (items.length === 0) throw new Error("No ASH videos for the newest-ASH lineup.");
  const ordered = items.map((item, index) => ({ ...item, order: index + 1 }));
  for (const item of ordered as unknown as { order: number; title: string; published_at: string }[]) console.log(`  ${item.order}. ${item.published_at?.slice(0, 16)} ${item.title}`);
  // Keep the committed catalog: the prep step fills any shortfall from it.
  let catalog: unknown[] = [];
  if (fallbackPath) {
    const { readFile } = await import("node:fs/promises");
    catalog = (JSON.parse(await readFile(fallbackPath, "utf8")) as { catalog?: unknown[] }).catalog ?? [];
  }
  await writeFile(out, `${JSON.stringify({ days: [{ date: "lineup", items: ordered }], catalog }, null, 2)}\n`);
}

async function main() {
  if (process.argv[2] === "newest-ash") {
    const [, , , out, seconds, fallbackPath, fallbackDay] = process.argv;
    return newestAsh(out, Number(seconds) || BLOCK_SECONDS, fallbackPath, fallbackDay);
  }
  const token = await accessToken();
  const { channelId, channelTitle, uploadsFound, videos } = await listChannelVideos(token);
  const catalog = orderCatalog(videos);
  if (catalog.length === 0) throw new Error(`No public, processed uploads found on ${channelTitle} (${uploadsFound} uploads scanned).`);
  const days = allocateDays(catalog, MEETING_DAYS);

  const playlist = {
    meeting: "ASH 2026 (68th ASH Annual Meeting)",
    meeting_dates: MEETING_DAYS,
    channel: { id: channelId, title: channelTitle },
    generated_at: new Date().toISOString(),
    block_seconds: BLOCK_SECONDS,
    air_schedule: AIR_SCHEDULE,
    ordering: "Public English uploads only. ASH coverage first, then other hematology, then everything else; newest first within each group. Days fill with whole videos in order; anything short of 3 hours is padded with public/rendered/fallback-loop.mp4. Every air block of a day plays that day's lineup.",
    uploads_scanned: uploadsFound,
    catalog_count: catalog.length,
    catalog_seconds: catalog.reduce((sum, item) => sum + item.duration_seconds, 0),
    days,
    catalog
  };
  await mkdir(dirname(OUTPUT), { recursive: true });
  await writeFile(OUTPUT, `${JSON.stringify(playlist, null, 2)}\n`);

  console.log(`Channel: ${channelTitle} (${channelId}); ${uploadsFound} uploads scanned, ${catalog.length} in catalog.`);
  for (const day of days) {
    console.log(`${day.date} ${day.label}: ${day.items.length} videos, ${(day.program_seconds / 60).toFixed(1)} min${day.includes_reruns ? " (includes reruns)" : ""}`);
    for (const item of day.items) console.log(`  ${item.order}. [${item.group}] ${item.title} (${Math.round(item.duration_seconds / 60)} min) ${item.url}`);
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});

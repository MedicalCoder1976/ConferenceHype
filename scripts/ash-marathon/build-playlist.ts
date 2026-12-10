// Builds content/broadcasts/ash-2026-marathon/playlist.json: every public
// ConferenceHype upload, ordered (ASH coverage, then hematology, then the
// rest, newest first) and split into one 3-hour block per ASH meeting day.
//
// Runs in GitHub Actions (.github/workflows/ash-marathon-playlist.yml) with
// the channel's existing YouTube OAuth secrets.
//
// Env: YOUTUBE_OAUTH_CLIENT_ID / _SECRET / _REFRESH_TOKEN (required)
//      ASH_AIR_START_UTC  HH:MM, default 14:00 (9:00 AM US Eastern)
//      PLAYLIST_PATH      output path override
import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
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

async function main() {
  const airStart = process.env.ASH_AIR_START_UTC || "14:00";
  if (!/^\d{2}:\d{2}$/.test(airStart)) throw new Error(`ASH_AIR_START_UTC must be HH:MM, got ${airStart}`);
  const token = await accessToken();
  const { channelId, channelTitle, uploadsFound, videos } = await listChannelVideos(token);
  const catalog = orderCatalog(videos);
  if (catalog.length === 0) throw new Error(`No public, processed uploads found on ${channelTitle} (${uploadsFound} uploads scanned).`);
  const days = allocateDays(catalog, MEETING_DAYS, airStart);

  const playlist = {
    meeting: "ASH 2026 (68th ASH Annual Meeting)",
    meeting_dates: MEETING_DAYS,
    channel: { id: channelId, title: channelTitle },
    generated_at: new Date().toISOString(),
    block_seconds: BLOCK_SECONDS,
    ordering: "Public English uploads only. ASH coverage first, then other hematology, then everything else; newest first within each group. Days fill with whole videos in order; anything short of 3 hours is padded with public/rendered/fallback-loop.mp4.",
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
    console.log(`${day.label} ${day.air_start_utc}: ${day.items.length} videos, ${(day.program_seconds / 60).toFixed(1)} min${day.includes_reruns ? " (includes reruns)" : ""}`);
    for (const item of day.items) console.log(`  ${item.order}. [${item.group}] ${item.title} (${Math.round(item.duration_seconds / 60)} min) ${item.url}`);
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});

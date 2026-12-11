// Creates today's YouTube live broadcast for the ASH marathon and binds it to
// a reusable RTMP stream, then hands the ingest URL + key to the workflow.
//
// The broadcast is public with enableAutoStart/enableAutoStop, so it goes live
// as soon as ffmpeg's data arrives and ends when the stream stops: no manual
// "Go live" click in YouTube Studio. Re-running for the same day reuses the
// broadcast instead of creating a duplicate.
//
// Env: YOUTUBE_OAUTH_* (scope https://www.googleapis.com/auth/youtube)
//      DAY_DATE, PLAYLIST_PATH, GITHUB_OUTPUT
//      AIR_START (ISO), FORCE=1 to air again after today's broadcast completed
//      YOUTUBE_STREAM_KEY (optional) reuse an existing Studio stream key
//
// Also the duplicate-run guard: several cron entries fire each morning (GitHub
// drops or delays scheduled runs in this repo), and the workflow's concurrency
// group runs them one at a time. If today's broadcast is already live or
// complete, this prints already_aired=true and the workflow stops there.
import { appendFile, readFile } from "node:fs/promises";
import { MEETING_DAYS } from "./schedule";

const API = "https://www.googleapis.com/youtube/v3";
export const BROADCAST_NAME = "Hematology Marathon Broadcast";
const STREAM_TITLE = `ConferenceHype ${BROADCAST_NAME}`;

type LiveStream = { id: string; snippet?: { title?: string }; cdn?: { ingestionInfo?: { ingestionAddress?: string; streamName?: string } } };
type LiveBroadcast = { id: string; snippet?: { title?: string }; status?: { lifeCycleStatus?: string }; contentDetails?: { boundStreamId?: string } };

async function accessToken() {
  const { YOUTUBE_OAUTH_CLIENT_ID, YOUTUBE_OAUTH_CLIENT_SECRET, YOUTUBE_OAUTH_REFRESH_TOKEN } = process.env;
  if (!YOUTUBE_OAUTH_CLIENT_ID || !YOUTUBE_OAUTH_CLIENT_SECRET || !YOUTUBE_OAUTH_REFRESH_TOKEN) throw new Error("YouTube OAuth secrets are not configured.");
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: YOUTUBE_OAUTH_CLIENT_ID, client_secret: YOUTUBE_OAUTH_CLIENT_SECRET, refresh_token: YOUTUBE_OAUTH_REFRESH_TOKEN, grant_type: "refresh_token" })
  });
  if (!response.ok) throw new Error(`YouTube OAuth refresh failed: ${response.status} ${await response.text()}`);
  return ((await response.json()) as { access_token: string }).access_token;
}

async function youtube<T>(token: string, path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(`${API}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...(init.headers ?? {}) }
  });
  if (!response.ok) throw new Error(`YouTube ${init.method ?? "GET"} ${path.split("?")[0]} failed: ${response.status} ${(await response.text()).slice(0, 500)}`);
  return (await response.json()) as T;
}

async function output(name: string, value: string, secret = false) {
  if (secret) console.log(`::add-mask::${value}`);
  if (process.env.GITHUB_OUTPUT) await appendFile(process.env.GITHUB_OUTPUT, `${name}=${value}\n`);
}

async function main() {
  const date = process.env.DAY_DATE ?? new Date().toISOString().slice(0, 10);
  // The public name comes from here, not from the playlist's day labels, so a
  // playlist built before the rename still airs under the current name.
  const dayNumber = MEETING_DAYS.indexOf(date) + 1;
  const label = dayNumber > 0 ? `${BROADCAST_NAME} Day ${dayNumber}` : BROADCAST_NAME;
  const playlist = JSON.parse(await readFile(process.env.PLAYLIST_PATH ?? "content/broadcasts/ash-2026-marathon/playlist.json", "utf8")) as {
    days: { date: string; items: { order: number; title: string; url: string }[] }[];
  };
  const day = playlist.days.find((d) => d.date === date);
  const token = await accessToken();
  const title = `${label} | ConferenceHype`.slice(0, 100);
  const existing = await youtube<{ items?: LiveBroadcast[] }>(token, "/liveBroadcasts?part=id,snippet,status,contentDetails&mine=true&maxResults=50");
  const today = (existing.items ?? []).filter((b) => b.snippet?.title === title);
  const done = today.find((b) => ["live", "liveStarting", "complete"].includes(b.status?.lifeCycleStatus ?? ""));
  if (done && process.env.FORCE !== "1") {
    console.log(`Today's broadcast ${done.id} is already ${done.status?.lifeCycleStatus}; nothing to do (dispatch with force to air again).`);
    await output("already_aired", "true");
    return;
  }
  await output("already_aired", "false");

  // 1. Stream: reuse the Studio key if given, else our own named stream, else create one.
  const streams = await youtube<{ items?: LiveStream[] }>(token, "/liveStreams?part=id,snippet,cdn&mine=true&maxResults=50");
  const wantedKey = process.env.YOUTUBE_STREAM_KEY?.trim();
  let stream =
    (wantedKey ? streams.items?.find((s) => s.cdn?.ingestionInfo?.streamName === wantedKey) : undefined) ??
    streams.items?.find((s) => s.snippet?.title === STREAM_TITLE);
  if (!stream) {
    stream = await youtube<LiveStream>(token, "/liveStreams?part=snippet,cdn,contentDetails", {
      method: "POST",
      body: JSON.stringify({
        snippet: { title: STREAM_TITLE },
        cdn: { frameRate: "30fps", ingestionType: "rtmp", resolution: "720p" },
        contentDetails: { isReusable: true }
      })
    });
    console.log(`Created reusable live stream ${stream.id}.`);
  }
  const ingest = stream.cdn?.ingestionInfo;
  if (!ingest?.ingestionAddress || !ingest.streamName) throw new Error(`Live stream ${stream.id} has no RTMP ingestion info.`);

  // 2. Broadcast for today: reuse one that is not finished yet, else create it.
  let broadcast = today.find((b) => ["created", "ready", "testStarting", "testing"].includes(b.status?.lifeCycleStatus ?? ""));
  if (!broadcast) {
    const lineup = (day?.items ?? []).map((item) => `${item.order}. ${item.title}`).join("\n");
    const description = [
      `${label}: three hours of ConferenceHype hematology coverage, back to back.`,
      "",
      lineup ? `Today's lineup:\n${lineup}` : "",
      "",
      "ConferenceHype summarizes medical meeting news for clinicians. Educational only, not medical advice."
    ]
      .filter((line, i, all) => line !== "" || all[i - 1] !== "")
      .join("\n")
      .slice(0, 4900);
    broadcast = await youtube<LiveBroadcast>(token, "/liveBroadcasts?part=snippet,status,contentDetails", {
      method: "POST",
      body: JSON.stringify({
        snippet: { title, description, scheduledStartTime: new Date(Math.max(Date.parse(process.env.AIR_START ?? "") || 0, Date.now() + 60_000)).toISOString() },
        status: { privacyStatus: "public", selfDeclaredMadeForKids: false },
        contentDetails: { enableAutoStart: true, enableAutoStop: true, enableDvr: true, latencyPreference: "normal" }
      })
    });
    console.log(`Created live broadcast ${broadcast.id}: ${title}`);
  } else {
    console.log(`Reusing live broadcast ${broadcast.id} (${broadcast.status?.lifeCycleStatus}).`);
  }
  if (broadcast.contentDetails?.boundStreamId !== stream.id) {
    await youtube(token, `/liveBroadcasts/bind?part=id,contentDetails&id=${broadcast.id}&streamId=${stream.id}`, { method: "POST" });
  }

  await output("youtube_rtmp_url", ingest.ingestionAddress, false);
  await output("youtube_stream_key", ingest.streamName, true);
  await output("youtube_broadcast_id", broadcast.id);
  await output("youtube_watch_url", `https://www.youtube.com/watch?v=${broadcast.id}`);
  console.log(`Watch: https://www.youtube.com/watch?v=${broadcast.id}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});

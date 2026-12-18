// Sets up the YouTube live event for one Hematology Marathon Broadcast block
// and hands the RTMP ingest URL + key to the workflow. See blocks.ts for the
// schedule: morning and afternoon each get their own event; the 6-hour
// evening event is shared by the evening-1 and evening-2 runs.
//
// The event is public and auto-starts when ffmpeg's data arrives. Morning and
// afternoon also auto-stop when the stream stops. The evening event does not
// (so the hand-over between its two runs does not end it); the evening-2 run
// ends it explicitly with `youtube-live.ts end`.
//
// A run reuses an unfinished event with the same title instead of creating a
// duplicate, so a retried block resumes the same live event.
//
// Env: YOUTUBE_OAUTH_* (scope https://www.googleapis.com/auth/youtube)
//      EVENT_TITLE, EVENT_START (ISO), AUTO_STOP ("true"/"false"),
//      DAY_DATE, PLAYLIST_PATH, GITHUB_OUTPUT
//      YOUTUBE_STREAM_KEY (optional) reuse an existing Studio stream key
//      `end` mode: YOUTUBE_BROADCAST_ID
//      `kick` mode: starts due Marathon events whose stream is active but which are still waiting
//      `stream-status` mode: prints the STREAM_TITLE stream's streamStatus
import { appendFile, readFile } from "node:fs/promises";
import { BROADCAST_NAME } from "./blocks";
import { cleanLineup } from "./schedule";

import { youtubeDescriptionFooter } from "../../lib/site/socialLinks";
const API = "https://www.googleapis.com/youtube/v3";
// STREAM_TITLE / EVENT_COVERAGE let another marathon (e.g. the Breast Cancer
// Marathon Broadcast) use its own ingest stream and wording on the same channel.
const STREAM_TITLE = process.env.STREAM_TITLE?.trim() || `ConferenceHype ${BROADCAST_NAME}`;
const COVERAGE = process.env.EVENT_COVERAGE?.trim() || "hematology";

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

async function endBroadcast(token: string, id: string) {
  await youtube(token, `/liveBroadcasts/transition?part=id,status&broadcastStatus=complete&id=${encodeURIComponent(id)}`, { method: "POST" });
  console.log(`Ended live broadcast ${id}.`);
}

async function main() {
  const token = await accessToken();
  if (process.argv[2] === "stream-status") {
    // Prints the ingest stream's status (active, inactive, ready, ...) for a watchdog.
    const streams = await youtube<{ items?: (LiveStream & { status?: { streamStatus?: string; healthStatus?: { status?: string } } })[] }>(
      token, "/liveStreams?part=id,snippet,status&mine=true&maxResults=50");
    const stream = streams.items?.find((item) => item.snippet?.title === STREAM_TITLE);
    console.log(stream?.status?.streamStatus ?? "missing");
    return;
  }
  if (process.argv[2] === "kick") {
    // Starts any due event that is still waiting although its bound stream is
    // already receiving video. Auto-start can miss a 3-second hand-over
    // between two events on the same ingest stream.
    const now = Date.now();
    const broadcasts = await youtube<{ items?: (LiveBroadcast & { snippet?: { title?: string; scheduledStartTime?: string } })[] }>(
      token, "/liveBroadcasts?part=id,snippet,status,contentDetails&broadcastStatus=upcoming&maxResults=50");
    const streams = await youtube<{ items?: { id: string; status?: { streamStatus?: string } }[] }>(token, "/liveStreams?part=id,status&mine=true&maxResults=50");
    const active = new Set((streams.items ?? []).filter((item) => item.status?.streamStatus === "active").map((item) => item.id));
    for (const stream of streams.items ?? []) console.log(`stream ${stream.id}: ${stream.status?.streamStatus}`);
    const all = await youtube<{ items?: (LiveBroadcast & { snippet?: { title?: string; scheduledStartTime?: string } })[] }>(
      token, "/liveBroadcasts?part=id,snippet,status,contentDetails&mine=true&maxResults=15");
    for (const item of all.items ?? []) console.log(`broadcast ${item.id} [${item.status?.lifeCycleStatus}] bound ${item.contentDetails?.boundStreamId}: ${item.snippet?.title}`);
    const candidates = [...(broadcasts.items ?? []), ...(all.items ?? []).filter((item) => !(broadcasts.items ?? []).some((b) => b.id === item.id))]
      .filter((item) => ["ready", "testing"].includes(item.status?.lifeCycleStatus ?? ""));
    for (const item of candidates) {
      const title = item.snippet?.title ?? "";
      const due = Date.parse(item.snippet?.scheduledStartTime ?? "") <= now;
      if (!/Marathon Broadcast/.test(title) || !due || !item.contentDetails?.boundStreamId || !active.has(item.contentDetails.boundStreamId)) continue;
      let status = item.status?.lifeCycleStatus ?? "";
      console.log(`${item.id} ${title}: ${status}, stream active`);
      for (const next of ["testing", "live"]) {
        if (status === "live" || status === next) continue;
        if (next === "testing" && status !== "ready") continue;
        try {
          await youtube(token, `/liveBroadcasts/transition?part=id,status&broadcastStatus=${next}&id=${encodeURIComponent(item.id)}`, { method: "POST" });
          console.log(`  -> ${next}`);
        } catch (error) {
          console.log(`  ${next} failed: ${(error as Error).message.slice(0, 300)}`);
        }
        for (let i = 0; i < 12; i += 1) {
          await new Promise((resolve) => setTimeout(resolve, 5000));
          const check = await youtube<{ items?: LiveBroadcast[] }>(token, `/liveBroadcasts?part=status&id=${encodeURIComponent(item.id)}`);
          status = check.items?.[0]?.status?.lifeCycleStatus ?? status;
          if (status === next || status === "live") break;
        }
        console.log(`  now ${status}`);
      }
    }
    return;
  }
  if (process.argv[2] === "end") {
    const id = process.env.YOUTUBE_BROADCAST_ID;
    if (!id) throw new Error("YOUTUBE_BROADCAST_ID is required to end a broadcast.");
    return endBroadcast(token, id);
  }

  if (process.argv[2] === "thumbnail") {
    // Broadcast rule (operator, 2026-12-18): every live event gets a branded
    // thumbnail (show, meeting, block time) instead of a random stream frame.
    const id = process.env.YOUTUBE_BROADCAST_ID;
    const file = process.env.THUMBNAIL_FILE;
    if (!id || !file) throw new Error("YOUTUBE_BROADCAST_ID and THUMBNAIL_FILE are required.");
    const response = await fetch(`https://www.googleapis.com/upload/youtube/v3/thumbnails/set?videoId=${encodeURIComponent(id)}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "image/png" },
      body: await readFile(file)
    });
    if (!response.ok) throw new Error(`YouTube thumbnail upload failed: ${response.status} ${(await response.text()).slice(0, 300)}`);
    console.log(`Set the thumbnail of ${id}.`);
    return;
  }

  const title = process.env.EVENT_TITLE;
  if (!title) throw new Error("EVENT_TITLE is required.");
  const date = process.env.DAY_DATE ?? "";
  const autoStop = process.env.AUTO_STOP !== "false";
  type LineupItem = { order: number; video_id: string; title: string; published_at?: string };
  type LineupDoc = { days: { date: string; items: LineupItem[] }[] };
  const playlist = JSON.parse(await readFile(process.env.PLAYLIST_PATH ?? "content/broadcasts/ash-2026-marathon/playlist.json", "utf8")) as LineupDoc;
  // Muse (Dec 14): the description listed the whole-channel day plan (a
  // breast-surgery and an Alzheimer's video, one CLL title twice), not what
  // the block airs. Use the block's own lineup file when it has one, cleaned
  // like the stream (schedule.ts cleanLineup).
  const spec = process.env.LINEUP ?? "";
  const fresh = spec === "newest-ash" || spec.startsWith("fresh:");
  const fileSpec = spec.startsWith("file:") ? spec.slice(5) : spec.match(/tail=([^;]+)/)?.[1] ?? "";
  let lineupItems: LineupItem[] = playlist.days.find((d) => d.date === date)?.items ?? [];
  if (fileSpec.includes("#")) {
    const [path, key] = fileSpec.split("#");
    try {
      const doc = JSON.parse(await readFile(path, "utf8")) as LineupDoc;
      lineupItems = doc.days.find((d) => d.date === key)?.items ?? lineupItems;
    } catch {
      // keep the day plan
    }
  }
  const cleaned = cleanLineup(lineupItems, {
    date,
    includeRegex: process.env.FILL_TITLE_REGEX || undefined,
    excludeRegex: process.env.FILL_EXCLUDE_REGEX || undefined
  });
  const day = { items: cleaned.map((item, index) => ({ ...item, order: index + 1 })) };
  const lineupIntro = fresh ? "The newest ASH 2026 LIVE update videos from this channel, then:" : "";

  // 1. Stream: reuse the Studio key if given, else our own named stream, else create one.
  const streams = await youtube<{ items?: LiveStream[] }>(token, "/liveStreams?part=id,snippet,cdn&mine=true&maxResults=50");
  // STREAM_VARIANT gives each event its own ingest stream ("... (afternoon)"),
  // so a 3-second hand-over between two events is a fresh connection on a
  // different stream: auto-start missed the hand-over on one shared stream.
  const variant = process.env.STREAM_VARIANT?.trim();
  const streamTitle = variant ? `${STREAM_TITLE} (${variant})` : STREAM_TITLE;
  const wantedKey = variant ? undefined : process.env.YOUTUBE_STREAM_KEY?.trim();
  let stream =
    (wantedKey ? streams.items?.find((s) => s.cdn?.ingestionInfo?.streamName === wantedKey) : undefined) ??
    streams.items?.find((s) => s.snippet?.title === streamTitle);
  if (!stream) {
    stream = await youtube<LiveStream>(token, "/liveStreams?part=snippet,cdn,contentDetails", {
      method: "POST",
      body: JSON.stringify({
        snippet: { title: streamTitle },
        cdn: { frameRate: "variable", ingestionType: "rtmp", resolution: "variable" },
        contentDetails: { isReusable: true }
      })
    });
    console.log(`Created reusable live stream ${stream.id}.`);
  }
  const ingest = stream.cdn?.ingestionInfo;
  if (!ingest?.ingestionAddress || !ingest.streamName) throw new Error(`Live stream ${stream.id} has no RTMP ingestion info.`);

  // 2. This block's event: reuse an unfinished one with the same title, else create it.
  const existing = await youtube<{ items?: LiveBroadcast[] }>(token, "/liveBroadcasts?part=id,snippet,status,contentDetails&mine=true&maxResults=50");
  let broadcast = existing.items?.find(
    (b) => b.snippet?.title === title && ["created", "ready", "testStarting", "testing", "liveStarting", "live"].includes(b.status?.lifeCycleStatus ?? "")
  );
  if (!broadcast) {
    const lineup = [lineupIntro, ...(day?.items ?? []).map((item) => `${item.order}. ${item.title}`)].filter(Boolean).join("\n");
    const description = [
      `${title.replace(/ \| ConferenceHype$/, "")}: ConferenceHype ${COVERAGE} coverage, back to back.`,
      "",
      lineup ? `Lineup:\n${lineup}` : "",
      "",
      "ConferenceHype summarizes medical meeting news for clinicians. Educational only, not medical advice.",
      "",
      // Muse review (Dec 14 2026): the live description had no links or CTA.
      ...youtubeDescriptionFooter()
    ]
      .filter((line, i, all) => line !== "" || all[i - 1] !== "")
      .join("\n")
      .slice(0, 4900);
    broadcast = await youtube<LiveBroadcast>(token, "/liveBroadcasts?part=snippet,status,contentDetails", {
      method: "POST",
      body: JSON.stringify({
        snippet: { title, description, scheduledStartTime: new Date(Math.max(Date.parse(process.env.EVENT_START ?? "") || 0, Date.now() + 60_000)).toISOString() },
        status: { privacyStatus: "public", selfDeclaredMadeForKids: false },
        contentDetails: { enableAutoStart: true, enableAutoStop: autoStop, enableDvr: true, latencyPreference: "normal" }
      })
    });
    console.log(`Created live broadcast ${broadcast.id}: ${title} (auto-stop ${autoStop})`);
  } else {
    console.log(`Reusing live broadcast ${broadcast.id} (${broadcast.status?.lifeCycleStatus}): ${title}`);
  }
  if (broadcast.contentDetails?.boundStreamId !== stream.id) {
    await youtube(token, `/liveBroadcasts/bind?part=id,contentDetails&id=${broadcast.id}&streamId=${stream.id}`, { method: "POST" });
  }

  await output("youtube_rtmp_url", ingest.ingestionAddress);
  await output("youtube_stream_key", ingest.streamName, true);
  await output("youtube_broadcast_id", broadcast.id);
  await output("youtube_watch_url", `https://www.youtube.com/watch?v=${broadcast.id}`);
  console.log(`Watch: https://www.youtube.com/watch?v=${broadcast.id}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});

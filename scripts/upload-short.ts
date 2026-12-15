import { readFile } from "node:fs/promises";
import { loadEnvConfig } from "@next/env";
import { getYoutubeAccessToken, uploadVideoToYoutube } from "@/lib/youtube/uploadBroadcastVideo";
import { broadcastDisclaimer } from "@/lib/generation/disclaimers";

loadEnvConfig(process.cwd());

// Uploads one Short rendered by shorts-engine/scripts/render_short.py.
// Deliberately separate from that renderer: this reuses the same
// title/description normalization, tag limits, and OAuth upload flow every
// other ConferenceHype video already goes through
// (lib/youtube/uploadBroadcastVideo.ts), instead of re-implementing YouTube
// API handling a second time in a standalone Python/Node tool.
//
// Manual by design -- this is not wired into any cron or GitHub Actions
// schedule. Run it by hand:
//   UPLOAD_MANIFEST=shorts-engine/output/<slotId>_upload.json npx tsx scripts/upload-short.ts
// Add PUBLISH=true to go public immediately; otherwise the upload is
// private so the operator can review it in YouTube Studio first.

type UploadManifest = {
  slotId: string;
  videoPath: string;
  youtubeTitle: string;
  youtubeDescription: string;
  hashtags: string[];
  relatedVideoTitle: string;
  relatedVideoUrl: string;
};

const CATEGORY_ID = "27"; // Education -- same category every other ConferenceHype upload uses

function required(name: string) {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`${name} is required.`);
  return value;
}

function buildDescription(manifest: UploadManifest) {
  const relatedBlock = `Full breakdown: ${manifest.relatedVideoTitle}\n${manifest.relatedVideoUrl}`;
  const hashtagLine = manifest.hashtags.join(" ");
  return [manifest.youtubeDescription, relatedBlock, broadcastDisclaimer, hashtagLine]
    .filter(Boolean)
    .join("\n\n");
}

async function main() {
  const manifestPath = required("UPLOAD_MANIFEST");
  const manifest = JSON.parse(await readFile(manifestPath, "utf-8")) as UploadManifest;

  const publish = process.env.PUBLISH === "true";
  const accessToken = await getYoutubeAccessToken();

  const tags = manifest.hashtags.map((tag) => tag.replace(/^#/, "")).filter(Boolean);

  const uploaded = await uploadVideoToYoutube({
    filePath: manifest.videoPath,
    accessToken,
    title: manifest.youtubeTitle,
    description: buildDescription(manifest),
    tags,
    categoryId: CATEGORY_ID,
    privacyStatus: publish ? "public" : "private"
  });

  console.log(JSON.stringify({
    ok: true,
    slotId: manifest.slotId,
    youtubeVideoId: uploaded.id,
    youtubeUrl: `https://www.youtube.com/shorts/${uploaded.id}`,
    privacyStatus: uploaded.status?.privacyStatus
  }, null, 2));

  if (!publish) {
    console.log(
      `\nUploaded PRIVATE for review. To publish: make it public in YouTube Studio, ` +
      `or re-run with PUBLISH=true.\n` +
      `Reminder: the Data API has no field for a Short's "Related video" panel -- ` +
      `set that manually in YouTube Studio, pointing at: ${manifest.relatedVideoUrl}`
    );
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});

// Public URL of one video page: /videos/<readable-title>-<youtube id>.
// The id is what the page is looked up by, so a retitled video keeps working
// (the page redirects to the current spelling). Client-safe.
const VIDEO_ID_AT_END = /(?:^|-)([A-Za-z0-9_-]{11})$/;

export function slugify(value: string, maxLength = 70) {
  const base = value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/['’]/g, "")
    .replace(/&/g, " and ")
    .replace(/%/g, " percent ")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (base.length <= maxLength) return base;
  const cut = base.slice(0, maxLength + 1);
  return cut.slice(0, Math.max(cut.lastIndexOf("-"), 1)).replace(/-+$/, "");
}

export function videoSlug(video: { videoId: string; title: string }) {
  const words = slugify(video.title);
  return words ? `${words}-${video.videoId}` : video.videoId;
}

export function videoPath(video: { videoId: string; title: string }) {
  return `/videos/${videoSlug(video)}`;
}

export function videoIdFromSlug(slug: string) {
  return slug.match(VIDEO_ID_AT_END)?.[1] ?? null;
}

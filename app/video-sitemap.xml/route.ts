import { youtubeThumbnail } from "@/lib/conferences/types";
import { absoluteUrl } from "@/lib/seo/site";
import { escapeXml, xmlResponse } from "@/lib/seo/xml";
import { loadLibrary } from "@/lib/videos/library";
import { videoPath } from "@/lib/videos/slug";

export const dynamic = "force-dynamic";

// Written by hand because Next's sitemap helper does not escape "&" in titles.
export async function GET() {
  const entries = (await loadLibrary()).map(
    (video) => `<url><loc>${escapeXml(absoluteUrl(videoPath(video)))}</loc><video:video>
<video:thumbnail_loc>${escapeXml(youtubeThumbnail(video.videoId))}</video:thumbnail_loc>
<video:title>${escapeXml(video.title)}</video:title>
<video:description>${escapeXml(video.lead || video.title)}</video:description>
<video:player_loc>${escapeXml(`https://www.youtube.com/embed/${video.videoId}`)}</video:player_loc>
<video:publication_date>${new Date(video.publishedAt).toISOString()}</video:publication_date>
</video:video></url>`
  );
  return xmlResponse(
    `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:video="http://www.google.com/schemas/sitemap-video/1.1">\n${entries.join("\n")}\n</urlset>`,
    "application/xml"
  );
}

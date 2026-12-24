import { absoluteUrl, SITE_DESCRIPTION, SITE_NAME } from "@/lib/seo/site";
import { escapeXml, xmlResponse } from "@/lib/seo/xml";
import { loadLibrary } from "@/lib/videos/library";
import { videoPath } from "@/lib/videos/slug";

export const dynamic = "force-dynamic";

export async function GET() {
  const items = (await loadLibrary()).slice(0, 50).map((video) => {
    const url = escapeXml(absoluteUrl(videoPath(video)));
    return `<item><title>${escapeXml(video.title)}</title><link>${url}</link><guid isPermaLink="false">${video.videoId}</guid><pubDate>${new Date(video.publishedAt).toUTCString()}</pubDate><description>${escapeXml(video.lead || video.title)}</description></item>`;
  });
  return xmlResponse(
    `<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom"><channel><title>${SITE_NAME}</title><link>${absoluteUrl("/")}</link><atom:link href="${absoluteUrl("/feed.xml")}" rel="self" type="application/rss+xml"/><description>${escapeXml(SITE_DESCRIPTION)}</description><language>en</language>\n${items.join("\n")}\n</channel></rss>`,
    "application/rss+xml"
  );
}

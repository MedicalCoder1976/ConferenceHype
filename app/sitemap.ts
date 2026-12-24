import type { MetadataRoute } from "next";
import { loadConferences } from "@/lib/conferences/hub";
import { absoluteUrl } from "@/lib/seo/site";
import { loadLibrary, loadSpecialties } from "@/lib/videos/library";
import { videoPath } from "@/lib/videos/slug";

export const dynamic = "force-dynamic";

// A failed database read throws (500), which crawlers retry. An empty sitemap
// would instead tell them the pages are gone.
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [library, conferences, specialties] = await Promise.all([loadLibrary(), loadConferences(), loadSpecialties()]);
  const newest = library[0]?.publishedAt;
  return [
    { url: absoluteUrl("/"), lastModified: newest },
    { url: absoluteUrl("/videos"), lastModified: newest },
    { url: absoluteUrl("/live") },
    { url: absoluteUrl("/team") },
    { url: absoluteUrl("/request-coverage") },
    { url: absoluteUrl("/terms") },
    ...specialties.map((specialty) => ({
      url: absoluteUrl(`/specialties/${specialty.slug}`),
      lastModified: specialty.videos[0]?.publishedAt
    })),
    ...conferences.map((conference) => ({
      url: absoluteUrl(`/conferences/${conference.slug}`),
      lastModified: conference.latestPublishedAt
    })),
    ...library.map((video) => ({ url: absoluteUrl(videoPath(video)), lastModified: video.publishedAt }))
  ];
}

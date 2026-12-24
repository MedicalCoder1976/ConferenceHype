import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site/socialLinks";

export default function robots(): MetadataRoute.Robots {
  return {
    // /admin is kept out of search with a noindex header (next.config.ts); a
    // crawler has to be able to fetch it to see that.
    rules: { userAgent: "*", allow: "/", disallow: "/api/" },
    sitemap: [`${SITE_URL}/sitemap.xml`, `${SITE_URL}/video-sitemap.xml`]
  };
}

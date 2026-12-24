import type { Metadata } from "next";
import { SITE_URL, X_PROFILE_URL, YOUTUBE_CHANNEL_URL } from "@/lib/site/socialLinks";

export const SITE_NAME = "ConferenceHype";
export const SITE_TITLE = "Medical Conference Coverage in Short Video Updates | ConferenceHype";
export const SITE_DESCRIPTION =
  "Short, source-linked video updates from medical conferences including ASCO, ESMO, ASH, SABCS and RSNA: trial results, FDA news and what to watch next.";

const ORGANIZATION_ID = `${SITE_URL}/#organization`;
const WEBSITE_ID = `${SITE_URL}/#website`;

export function absoluteUrl(path: string) {
  return new URL(path, SITE_URL).toString();
}

// Per-page metadata. Next replaces (does not merge) openGraph between layout
// and page, so every page has to restate the shared fields.
export function pageMetadata({
  title,
  description,
  path,
  image,
  type = "website",
  publishedTime,
  absoluteTitle = false
}: {
  title: string;
  description: string;
  path: string;
  image?: { url: string; width: number; height: number; alt: string };
  type?: "website" | "article";
  publishedTime?: string;
  absoluteTitle?: boolean;
}): Metadata {
  const images = [image ?? { url: "/opengraph-image", width: 1200, height: 630, alt: "ConferenceHype: medical conference coverage" }];
  return {
    title: absoluteTitle ? { absolute: title } : title,
    description,
    alternates: { canonical: path, types: { "application/rss+xml": "/feed.xml" } },
    openGraph: {
      title,
      description,
      url: path,
      siteName: SITE_NAME,
      locale: "en_US",
      images,
      ...(type === "article" ? { type, publishedTime } : { type })
    },
    twitter: { card: "summary_large_image", site: "@ConferenceHype", title, description, images: images.map((item) => item.url) }
  };
}

export function organizationLd() {
  return {
    "@type": "Organization",
    "@id": ORGANIZATION_ID,
    name: SITE_NAME,
    url: `${SITE_URL}/`,
    logo: { "@type": "ImageObject", url: absoluteUrl("/icon"), width: 192, height: 192 },
    description: SITE_DESCRIPTION,
    sameAs: [YOUTUBE_CHANNEL_URL, X_PROFILE_URL]
  };
}

export function websiteLd() {
  return {
    "@type": "WebSite",
    "@id": WEBSITE_ID,
    name: SITE_NAME,
    url: `${SITE_URL}/`,
    inLanguage: "en",
    publisher: { "@id": ORGANIZATION_ID }
  };
}

export type Crumb = { name: string; path: string };

export function breadcrumbLd(crumbs: Crumb[]) {
  return {
    "@type": "BreadcrumbList",
    itemListElement: crumbs.map((crumb, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: crumb.name,
      item: absoluteUrl(crumb.path)
    }))
  };
}

export function collectionLd({ name, description, path, items }: { name: string; description: string; path: string; items: Crumb[] }) {
  return {
    "@type": "CollectionPage",
    name,
    description,
    url: absoluteUrl(path),
    isPartOf: { "@id": WEBSITE_ID },
    publisher: { "@id": ORGANIZATION_ID },
    mainEntity: {
      "@type": "ItemList",
      numberOfItems: items.length,
      itemListElement: items.map((item, index) => ({
        "@type": "ListItem",
        position: index + 1,
        name: item.name,
        url: absoluteUrl(item.path)
      }))
    }
  };
}

export function videoLd({
  title,
  description,
  path,
  videoId,
  publishedAt,
  thumbnails
}: {
  title: string;
  description: string;
  path: string;
  videoId: string;
  publishedAt: string;
  thumbnails: string[];
}) {
  return {
    "@type": "VideoObject",
    name: title,
    description,
    thumbnailUrl: thumbnails,
    uploadDate: new Date(publishedAt).toISOString(),
    embedUrl: `https://www.youtube.com/embed/${videoId}`,
    url: absoluteUrl(path),
    inLanguage: "en",
    publisher: { "@id": ORGANIZATION_ID }
  };
}

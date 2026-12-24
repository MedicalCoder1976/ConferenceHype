import type { Metadata } from "next";
import Link from "next/link";
import { ConferenceBrowser } from "@/components/ConferenceBrowser";
import { JsonLd } from "@/components/JsonLd";
import { RequestCoverageStrip, SiteFooter, SiteHeader } from "@/components/SiteChrome";
import { loadConferences, toSummary } from "@/lib/conferences/hub";
import type { ConferenceSummary } from "@/lib/conferences/types";
import { collectionLd, organizationLd, pageMetadata, SITE_DESCRIPTION, SITE_TITLE, websiteLd } from "@/lib/seo/site";
import { slugify } from "@/lib/videos/slug";

export const dynamic = "force-dynamic";

export const metadata: Metadata = pageMetadata({
  title: SITE_TITLE,
  absoluteTitle: true,
  description: SITE_DESCRIPTION,
  path: "/"
});

export default async function Home() {
  // A database hiccup should not take the whole home page down.
  let conferences: ConferenceSummary[] = [];
  let loadFailed = false;
  try {
    conferences = (await loadConferences()).map(toSummary);
  } catch (error) {
    console.error(error);
    loadFailed = true;
  }
  const videoCount = conferences.reduce((total, conference) => total + conference.videoCount, 0);

  const specialties = [...new Set(conferences.map((conference) => conference.specialty))].sort();

  return (
    <main className="min-h-screen">
      <JsonLd
        graph={[
          organizationLd(),
          websiteLd(),
          collectionLd({
            name: "Medical conference coverage",
            description: SITE_DESCRIPTION,
            path: "/",
            items: conferences.map((conference) => ({ name: conference.fullName, path: `/conferences/${conference.slug}` }))
          })
        ]}
      />
      <SiteHeader active="conferences" />
      {loadFailed ? (
        <p className="mx-auto max-w-7xl px-4 py-6 text-sm font-semibold text-ink/70 sm:px-5 md:px-8">
          The conference list could not be loaded right now. Please try again in a minute.
        </p>
      ) : (
        <ConferenceBrowser
          conferences={conferences}
          intro={
            <div className="mt-5">
              <h1 className="text-3xl font-black leading-tight text-ink md:text-4xl">Medical conference coverage, one meeting at a time</h1>
              <p className="mt-2 max-w-3xl text-sm font-semibold leading-6 text-ink/75 md:text-base">
                Short, source-linked video updates on trial results, FDA news and new drugs. Pick a conference to watch every video we
                made from it, in series order.
                {videoCount > 0 ? ` ${conferences.length} conferences and ${videoCount} videos so far.` : ""}{" "}
                <Link href="/videos" className="text-broadcast underline">
                  See the newest videos
                </Link>
                .
              </p>
            </div>
          }
        />
      )}
      {specialties.length > 0 ? (
        <nav aria-labelledby="by-specialty" className="px-4 pb-8 sm:px-5 md:px-8">
          <div className="mx-auto max-w-7xl">
            <h2 id="by-specialty" className="text-2xl font-black text-ink">
              Coverage by specialty
            </h2>
            <ul className="mt-3 flex flex-wrap gap-2">
              {specialties.map((specialty) => (
                <li key={specialty}>
                  <Link
                    href={`/specialties/${slugify(specialty)}`}
                    className="inline-block border border-ink/15 bg-white px-3 py-2 text-sm font-bold text-ink hover:border-ink/40"
                  >
                    {specialty} conferences
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </nav>
      ) : null}
      <RequestCoverageStrip />
      <SiteFooter />
    </main>
  );
}

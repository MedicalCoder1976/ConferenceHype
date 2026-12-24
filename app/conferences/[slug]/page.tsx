import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { ConferenceBrowser } from "@/components/ConferenceBrowser";
import { ConferenceSeriesPlayer } from "@/components/ConferenceSeriesPlayer";
import { JsonLd } from "@/components/JsonLd";
import { RequestCoverageStrip, SiteFooter, SiteHeader } from "@/components/SiteChrome";
import { loadConferences, toSummary } from "@/lib/conferences/hub";
import { formatConferenceDates, type ConferenceDetail } from "@/lib/conferences/types";
import { breadcrumbLd, collectionLd, organizationLd, pageMetadata } from "@/lib/seo/site";
import { slugify, videoPath } from "@/lib/videos/slug";
import { clampText } from "@/lib/videos/text";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { slug } = await params;
  const conference = (await loadConferences()).find((item) => item.slug === slug);
  if (!conference) return { title: "Conference not found", robots: { index: false } };
  return pageMetadata({
    title: `${conference.displayName} Coverage: ${videoCount(conference)}`,
    description: clampText(describe(conference)),
    path: `/conferences/${conference.slug}`
  });
}

function videoCount({ videoCount: count }: ConferenceDetail) {
  return `${count} Video ${count === 1 ? "Update" : "Updates"}`;
}

function describe(conference: ConferenceDetail) {
  const when = formatConferenceDates(conference.startDate, conference.endDate);
  const place = [when, conference.city].filter(Boolean).join(", ");
  const latest = conference.videos[conference.videos.length - 1];
  return `${conference.fullName}${place ? ` (${place})` : ""}: source-linked ${conference.specialty.toLowerCase()} video updates. Latest: ${latest.headline}`;
}

export default async function ConferencePage({ params }: Params) {
  const { slug } = await params;
  const conferences = await loadConferences();
  const conference = conferences.find((item) => item.slug === slug);
  if (!conference) notFound();
  const dates = formatConferenceDates(conference.startDate, conference.endDate);

  const path = `/conferences/${conference.slug}`;
  const specialtyPath = `/specialties/${slugify(conference.specialty)}`;
  const crumbs = [
    { name: "Conferences", path: "/" },
    { name: conference.specialty, path: specialtyPath },
    { name: conference.displayName, path }
  ];
  const oldest = conference.videos[0];
  const place = [dates, conference.city].filter(Boolean).join(" in ");

  return (
    <main className="min-h-screen">
      <JsonLd
        graph={[
          organizationLd(),
          breadcrumbLd(crumbs),
          collectionLd({
            name: `${conference.fullName} coverage`,
            description: describe(conference),
            path,
            items: [...conference.videos].reverse().map((video) => ({ name: video.title, path: videoPath(video) }))
          })
        ]}
      />
      <SiteHeader active="conferences" />
      <section className="hype-grid border-b border-ink/10 px-4 py-6 sm:px-5 md:px-8">
        <div className="mx-auto max-w-7xl">
          <Breadcrumbs crumbs={crumbs} />
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <Link href={specialtyPath} className="bg-ink px-2 py-1 text-[11px] font-black uppercase text-white">
              {conference.specialty}
            </Link>
            {[dates, conference.city].filter(Boolean).length > 0 ? (
              <span className="text-xs font-bold text-ink/65">{[dates, conference.city].filter(Boolean).join(" · ")}</span>
            ) : null}
          </div>
          <h1 className="mt-2 text-3xl font-black leading-tight text-ink md:text-5xl">{conference.fullName} coverage</h1>
          <p className="mt-3 max-w-3xl text-base font-semibold leading-7 text-ink/75">
            {conference.videoCount === 1 ? "One short video update" : `${conference.videoCount} short video updates`} from{" "}
            {conference.fullName}
            {place ? ` (${place})` : ""}, with the full story and sources for each.
            {conference.videoCount > 1 ? ` The series starts with "${oldest.headline}".` : ""}
          </p>
          <div className="mt-5">
            <ConferenceSeriesPlayer videos={conference.videos} displayName={conference.displayName} />
          </div>
        </div>
      </section>
      <ConferenceBrowser conferences={conferences.map(toSummary)} heading="More conferences" currentSlug={conference.slug} />
      <RequestCoverageStrip />
      <SiteFooter />
    </main>
  );
}

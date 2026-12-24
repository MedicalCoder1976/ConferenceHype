import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { JsonLd } from "@/components/JsonLd";
import { RequestCoverageStrip, SiteFooter, SiteHeader } from "@/components/SiteChrome";
import { VideoGrid } from "@/components/VideoGrid";
import { formatConferenceDates } from "@/lib/conferences/types";
import { breadcrumbLd, collectionLd, organizationLd, pageMetadata } from "@/lib/seo/site";
import { loadSpecialties, type Specialty } from "@/lib/videos/library";
import { clampText } from "@/lib/videos/text";

export const dynamic = "force-dynamic";

const LATEST = 24;
type Params = { params: Promise<{ slug: string }> };

function nameList(names: string[]) {
  return names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

function describe(specialty: Specialty) {
  const names = specialty.conferences.slice(0, 5).map((conference) => conference.displayName);
  return `${specialty.name} conference updates from ${nameList(names)}: short, source-linked videos on trial results and news from each meeting.`;
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { slug } = await params;
  const specialty = (await loadSpecialties()).find((item) => item.slug === slug);
  if (!specialty) return { title: "Specialty not found", robots: { index: false } };
  return pageMetadata({
    title: `${specialty.name} Conference Coverage and Videos`,
    description: clampText(describe(specialty)),
    path: `/specialties/${slug}`
  });
}

export default async function SpecialtyPage({ params }: Params) {
  const { slug } = await params;
  const specialties = await loadSpecialties();
  const specialty = specialties.find((item) => item.slug === slug);
  if (!specialty) notFound();
  const path = `/specialties/${slug}`;
  const crumbs = [
    { name: "Conferences", path: "/" },
    { name: specialty.name, path }
  ];

  return (
    <main className="min-h-screen">
      <JsonLd
        graph={[
          organizationLd(),
          breadcrumbLd(crumbs),
          collectionLd({
            name: `${specialty.name} conference coverage`,
            description: describe(specialty),
            path,
            items: specialty.conferences.map((conference) => ({ name: conference.fullName, path: `/conferences/${conference.slug}` }))
          })
        ]}
      />
      <SiteHeader active="conferences" />
      <section className="hype-grid border-b border-ink/10 px-4 py-6 sm:px-5 md:px-8">
        <div className="mx-auto max-w-7xl">
          <Breadcrumbs crumbs={crumbs} />
          <h1 className="mt-3 text-3xl font-black leading-tight text-ink md:text-5xl">{specialty.name} conference coverage</h1>
          <p className="mt-3 max-w-3xl text-base font-semibold leading-7 text-ink/75">{describe(specialty)}</p>
          <h2 className="mt-6 text-2xl font-black text-ink">{specialty.name} meetings we cover</h2>
          <ul className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {specialty.conferences.map((conference) => (
              <li key={conference.slug}>
                <Link href={`/conferences/${conference.slug}`} className="grid h-full content-start gap-1 border border-ink/10 bg-white p-4 hover:border-ink/40">
                  <span className="text-base font-black leading-6 text-ink">{conference.fullName}</span>
                  <span className="text-xs font-semibold text-ink/65">
                    {[
                      formatConferenceDates(conference.startDate, conference.endDate),
                      conference.city,
                      `${conference.videoCount} ${conference.videoCount === 1 ? "video" : "videos"}`
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </section>
      <section className="px-4 py-8 sm:px-5 md:px-8">
        <div className="mx-auto max-w-7xl">
          <h2 className="text-2xl font-black text-ink">Latest {specialty.name.toLowerCase()} videos</h2>
          <VideoGrid videos={specialty.videos.slice(0, LATEST)} />
          <h2 className="mt-10 text-xl font-black text-ink">Other specialties</h2>
          <nav aria-label="Other specialties" className="mt-3 flex flex-wrap gap-2">
            {specialties
              .filter((item) => item.slug !== slug)
              .map((item) => (
                <Link key={item.slug} href={`/specialties/${item.slug}`} className="border border-ink/15 bg-white px-3 py-1.5 text-xs font-black uppercase text-ink/70 hover:border-ink/40">
                  {item.name}
                </Link>
              ))}
          </nav>
        </div>
      </section>
      <RequestCoverageStrip />
      <SiteFooter />
    </main>
  );
}

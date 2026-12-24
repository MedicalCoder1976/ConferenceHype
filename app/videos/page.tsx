import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { JsonLd } from "@/components/JsonLd";
import { RequestCoverageStrip, SiteFooter, SiteHeader } from "@/components/SiteChrome";
import { VideoGrid } from "@/components/VideoGrid";
import { breadcrumbLd, collectionLd, organizationLd, pageMetadata, websiteLd } from "@/lib/seo/site";
import { loadLibrary, loadSpecialties } from "@/lib/videos/library";
import { videoPath } from "@/lib/videos/slug";

export const dynamic = "force-dynamic";

const PER_PAGE = 48;
type Search = { searchParams: Promise<{ page?: string | string[] }> };

function pageNumber(value: string | string[] | undefined) {
  if (value === undefined) return 1;
  return typeof value === "string" && /^[1-9]\d{0,4}$/.test(value) ? Number(value) : null;
}

const pathFor = (page: number) => (page > 1 ? `/videos?page=${page}` : "/videos");
const DESCRIPTION =
  "Every ConferenceHype video, newest first: medical conference updates, clinical trial results, FDA decisions and drug news, each with its full story and sources.";

export async function generateMetadata({ searchParams }: Search): Promise<Metadata> {
  const page = pageNumber((await searchParams).page) ?? 1;
  return pageMetadata({
    title: page > 1 ? `All Medical Conference Videos, Page ${page}` : "All Medical Conference and Drug News Videos",
    description: page > 1 ? `Page ${page}. ${DESCRIPTION}`.slice(0, 158) : DESCRIPTION,
    path: pathFor(page)
  });
}

export default async function VideosPage({ searchParams }: Search) {
  const page = pageNumber((await searchParams).page);
  const [library, specialties] = await Promise.all([loadLibrary(), loadSpecialties()]);
  const pageCount = Math.max(Math.ceil(library.length / PER_PAGE), 1);
  if (page === null || page > pageCount) notFound();
  const videos = library.slice((page - 1) * PER_PAGE, page * PER_PAGE);
  const crumbs = [
    { name: "Conferences", path: "/" },
    { name: "Videos", path: "/videos" }
  ];

  return (
    <main className="min-h-screen">
      <JsonLd
        graph={[
          organizationLd(),
          websiteLd(),
          breadcrumbLd(crumbs),
          collectionLd({
            name: "ConferenceHype videos",
            description: DESCRIPTION,
            path: pathFor(page),
            items: videos.map((video) => ({ name: video.title, path: videoPath(video) }))
          })
        ]}
      />
      <SiteHeader active="videos" />
      <section className="px-4 py-6 sm:px-5 md:px-8">
        <div className="mx-auto max-w-7xl">
          <Breadcrumbs crumbs={crumbs} />
          <h1 className="mt-3 text-3xl font-black leading-tight text-ink md:text-4xl">
            All medical conference and drug news videos{page > 1 ? `, page ${page}` : ""}
          </h1>
          <p className="mt-2 max-w-3xl text-base font-semibold leading-7 text-ink/75">
            {library.length} short updates on trial results, FDA decisions and conference news, newest first. Each page has the full
            story behind the video and links to its sources.
          </p>
          <nav aria-label="Specialties" className="mt-4 flex flex-wrap gap-2">
            {specialties.map((specialty) => (
              <Link
                key={specialty.slug}
                href={`/specialties/${specialty.slug}`}
                className="border border-ink/15 bg-white px-3 py-1.5 text-xs font-black uppercase text-ink/70 hover:border-ink/40"
              >
                {specialty.name}
              </Link>
            ))}
          </nav>
          <VideoGrid videos={videos} headingLevel="h2" />
          {pageCount > 1 ? (
            <nav aria-label="Pages" className="mt-8 flex flex-wrap gap-2">
              {Array.from({ length: pageCount }, (_, index) => index + 1).map((number) => (
                <Link
                  key={number}
                  href={pathFor(number)}
                  aria-label={`Page ${number}`}
                  aria-current={number === page ? "page" : undefined}
                  className={`inline-flex min-h-11 min-w-11 items-center justify-center border px-3 text-sm font-black ${
                    number === page ? "border-ink bg-ink text-white" : "border-ink/20 bg-white text-ink"
                  }`}
                >
                  {number}
                </Link>
              ))}
            </nav>
          ) : null}
        </div>
      </section>
      <RequestCoverageStrip />
      <SiteFooter />
    </main>
  );
}

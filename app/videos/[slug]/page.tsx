import type { Metadata } from "next";
import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import { cache } from "react";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { JsonLd } from "@/components/JsonLd";
import { RequestCoverageStrip, SiteFooter, SiteHeader } from "@/components/SiteChrome";
import { VideoGrid } from "@/components/VideoGrid";
import { formatVideoDate, youtubeThumbnail } from "@/lib/conferences/types";
import { breadcrumbLd, organizationLd, pageMetadata, videoLd, type Crumb } from "@/lib/seo/site";
import { YOUTUBE_SUBSCRIBE_URL } from "@/lib/site/socialLinks";
import { loadLibrary, loadStory, type LibraryVideo } from "@/lib/videos/library";
import { slugify, videoIdFromSlug, videoPath, videoSlug } from "@/lib/videos/slug";
import { clampText, sourceHost } from "@/lib/videos/text";

// Built on first visit, then refreshed at most hourly.
export const revalidate = 3600;
export function generateStaticParams() {
  return [];
}

type Params = { params: Promise<{ slug: string }> };

const findVideo = cache(async (slug: string) => {
  const videoId = videoIdFromSlug(slug);
  if (!videoId) return null;
  const library = await loadLibrary();
  const video = library.find((item) => item.videoId === videoId);
  return video ? { video, library } : null;
});

const storyFor = cache(loadStory);

function summaryFor(video: LibraryVideo, paragraphs: string[]) {
  return video.lead || paragraphs[0] || video.title;
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { slug } = await params;
  const found = await findVideo(slug);
  if (!found) return { title: "Video not found", robots: { index: false } };
  const { video } = found;
  const { paragraphs } = await storyFor(video.broadcastId);
  return pageMetadata({
    title: video.title,
    // Video titles run to 100 characters, so the site name would only be cut off.
    absoluteTitle: true,
    description: clampText(summaryFor(video, paragraphs)),
    path: videoPath(video),
    type: "article",
    publishedTime: video.publishedAt,
    image: {
      url: `https://i.ytimg.com/vi/${video.videoId}/maxresdefault.jpg`,
      width: 1280,
      height: 720,
      alt: video.title
    }
  });
}

export default async function VideoPage({ params }: Params) {
  const { slug } = await params;
  const found = await findVideo(slug);
  if (!found) notFound();
  const { video, library } = found;
  if (slug !== videoSlug(video)) permanentRedirect(videoPath(video));

  const { paragraphs, sources: cited } = await storyFor(video.broadcastId);
  const sources = cited.length > 0 ? cited : video.sourceUrl ? [video.sourceUrl] : [];
  const { conference } = video;
  const path = videoPath(video);
  const crumbs: Crumb[] = [
    { name: "Conferences", path: "/" },
    conference
      ? { name: conference.displayName, path: `/conferences/${conference.slug}` }
      : { name: "Videos", path: "/videos" },
    { name: video.label ?? video.headline, path }
  ];

  // Library is newest first.
  const series = library.filter((item) => (item.conference?.slug ?? null) === (conference?.slug ?? null));
  const position = series.findIndex((item) => item.videoId === video.videoId);
  const newer = series[position - 1];
  const older = series[position + 1];
  const near = new Set([video.videoId, newer?.videoId, older?.videoId]);
  const sameSpecialty = conference
    ? library.filter((item) => item.conference?.specialty === conference.specialty && item.conference.slug !== conference.slug)
    : [];
  const related = [...series.slice(Math.max(position - 3, 0), position + 5), ...sameSpecialty]
    .filter((item) => !near.has(item.videoId))
    .slice(0, 6);

  return (
    <main className="min-h-screen">
      <JsonLd
        graph={[
          organizationLd(),
          breadcrumbLd(crumbs),
          videoLd({
            title: video.title,
            description: clampText(summaryFor(video, paragraphs), 600),
            path,
            videoId: video.videoId,
            publishedAt: video.publishedAt,
            thumbnails: [`https://i.ytimg.com/vi/${video.videoId}/maxresdefault.jpg`, youtubeThumbnail(video.videoId)]
          })
        ]}
      />
      <SiteHeader active="videos" />
      <article className="hype-grid border-b border-ink/10 px-4 py-6 sm:px-5 md:px-8">
        <div className="mx-auto max-w-4xl">
          <Breadcrumbs crumbs={crumbs} />
          <h1 className="mt-3 text-2xl font-black leading-tight text-ink md:text-4xl">{video.title}</h1>
          <p className="mt-2 text-sm font-semibold text-ink/70">
            Published <time dateTime={video.publishedAt}>{formatVideoDate(video.publishedAt)}</time>
            {conference ? (
              <>
                {" "}in{" "}
                <Link href={`/specialties/${slugify(conference.specialty)}`} className="text-broadcast underline">
                  {conference.specialty}
                </Link>
              </>
            ) : null}
          </p>
          <div className="mt-4 aspect-video w-full bg-ink shadow-panel">
            <iframe
              className="h-full w-full"
              src={`https://www.youtube.com/embed/${video.videoId}?rel=0&playsinline=1`}
              title={video.title}
              allow="accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
              referrerPolicy="strict-origin-when-cross-origin"
              allowFullScreen
            />
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <a
              href={YOUTUBE_SUBSCRIBE_URL}
              target="_blank"
              rel="noreferrer"
              className="inline-flex min-h-11 items-center bg-broadcast px-4 py-2 text-xs font-black uppercase text-white"
            >
              Subscribe on YouTube
            </a>
            <a
              href={`https://www.youtube.com/watch?v=${video.videoId}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex min-h-11 items-center border border-ink bg-white/70 px-4 py-2 text-xs font-black uppercase text-ink"
            >
              Open this video on YouTube
            </a>
          </div>

          {video.lead ? (
            <section className="mt-8">
              <h2 className="text-xl font-black text-ink">In this video</h2>
              <p className="mt-2 text-base font-semibold leading-7 text-ink/80">{clampText(video.lead, 600)}</p>
            </section>
          ) : null}

          {paragraphs.length > 0 ? (
            <section className="mt-8">
              <h2 className="text-xl font-black text-ink">The full story</h2>
              <div className="mt-3 grid gap-4 text-base leading-7 text-ink/85">
                {paragraphs.map((paragraph, index) => (
                  <p key={index}>{paragraph}</p>
                ))}
              </div>
            </section>
          ) : null}

          {sources.length > 0 ? (
            <section className="mt-8">
              <h2 className="text-xl font-black text-ink">{sources.length === 1 ? "Primary source" : "Sources"}</h2>
              <ul className="mt-2 grid gap-1 text-sm font-semibold">
                {sources.map((url) => (
                  <li key={url} className="min-w-0">
                    <a href={url} target="_blank" rel="noreferrer" className="break-words text-broadcast underline">
                      {sourceHost(url)}
                    </a>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          <p className="mt-8 border-l-4 border-broadcast bg-white/80 p-4 text-sm leading-6 text-ink/75">
            Developed with AI and accurate as of the publish date; results, approvals and meeting details can change. This is not medical
            advice, so check the details against the original sources and consult a qualified clinician. See our{" "}
            <Link href="/team" className="text-broadcast underline">
              editorial standards
            </Link>
            .
          </p>

          {newer || older ? (
            <nav aria-label="More in this series" className="mt-8 grid gap-3 sm:grid-cols-2">
              {older ? <SeriesLink video={older} label="Previous video" /> : <span className="hidden sm:block" />}
              {newer ? <SeriesLink video={newer} label="Next video" /> : null}
            </nav>
          ) : null}
        </div>
      </article>
      {related.length > 0 ? (
        <section className="px-4 py-8 sm:px-5 md:px-8">
          <div className="mx-auto max-w-7xl">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <h2 className="text-2xl font-black text-ink">Related videos</h2>
              <Link href={conference ? `/conferences/${conference.slug}` : "/videos"} className="text-sm font-black text-broadcast underline">
                {conference ? `All ${conference.displayName} coverage` : "All videos"}
              </Link>
            </div>
            <VideoGrid videos={related} />
          </div>
        </section>
      ) : null}
      <RequestCoverageStrip />
      <SiteFooter />
    </main>
  );
}

function SeriesLink({ video, label }: { video: LibraryVideo; label: string }) {
  return (
    <Link href={videoPath(video)} prefetch={false} className="grid content-start gap-1 border border-ink/15 bg-white p-4 hover:border-ink/40">
      <span className="text-[11px] font-black uppercase text-broadcast">{label}</span>
      <span className="text-sm font-bold leading-5 text-ink">{video.title}</span>
    </Link>
  );
}

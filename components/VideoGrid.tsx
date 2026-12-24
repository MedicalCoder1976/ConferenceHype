import Link from "next/link";
import { formatVideoDate, youtubeThumbnail } from "@/lib/conferences/types";
import type { LibraryVideo } from "@/lib/videos/library";
import { videoPath } from "@/lib/videos/slug";

export function VideoGrid({ videos, headingLevel: Heading = "h3" }: { videos: LibraryVideo[]; headingLevel?: "h2" | "h3" }) {
  return (
    <ul className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {videos.map((video) => (
        <li key={video.videoId} className="min-w-0">
          <Link href={videoPath(video)} prefetch={false} className="group grid h-full content-start border border-ink/10 bg-white hover:shadow-panel">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={youtubeThumbnail(video.videoId)}
              alt=""
              width={480}
              height={270}
              loading="lazy"
              className="aspect-video h-auto w-full bg-ink object-cover"
            />
            <div className="grid gap-1 p-4">
              <p className="text-[11px] font-black uppercase text-broadcast">{video.conference?.displayName ?? "Medical news"}</p>
              <Heading className="text-base font-black leading-6 text-ink group-hover:underline">{video.title}</Heading>
              <time dateTime={video.publishedAt} className="text-xs font-semibold text-ink/60">
                {formatVideoDate(video.publishedAt)}
              </time>
            </div>
          </Link>
        </li>
      ))}
    </ul>
  );
}

import { unstable_cache } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { descriptionLead } from "@/lib/videos/text";

// Every delivered video, straight from the broadcasts table. Shared by the
// conference hub, the video pages, the sitemaps and the feed.

export type PublishedRow = {
  id: string;
  meeting_label: string | null;
  title: string | null;
  specialty: string | null;
  youtube_video_id: string;
  created_at: string | null;
  source_url: string | null;
  // Opening of the YouTube description, without links and footers.
  lead: string;
};

// Checked against YouTube on 2026-12-24: these are deleted (404) or not
// publicly embeddable (403), so a page for them would show a dead player.
const UNAVAILABLE_VIDEO_IDS = new Set([
  "sn7bj6wrqds", "e9jnowjNO3Q", "3Mxg5Qsgctw", "L-ftvyzwwQU", "pms1oMMk28Q", "eJzp99vZOC4"
]);

// PostgREST returns at most 1,000 rows a request, so read in pages.
const PAGE = 1000;

async function fetchPublishedRows(): Promise<PublishedRow[]> {
  const supabase = createAdminClient();
  const rows: PublishedRow[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from("meeting_watch_broadcasts")
      .select("id,meeting_label,title,specialty,youtube_video_id,created_at,source_url,description")
      .in("status", ["verified", "uploaded"])
      .not("youtube_video_id", "is", null)
      .order("created_at", { ascending: true })
      .order("id", { ascending: true })
      .range(from, from + PAGE - 1);
    if (error) throw new Error(`Could not load published videos: ${error.message}`);
    for (const { description, ...row } of data ?? []) {
      if (UNAVAILABLE_VIDEO_IDS.has(row.youtube_video_id)) continue;
      rows.push({ ...row, lead: descriptionLead(description ?? "").slice(0, 600) } as PublishedRow);
    }
    if ((data ?? []).length < PAGE) return rows;
  }
}

// Five minutes, so a new release shows up quickly while crawlers and readers
// do not each trigger a full table read. A failed load is never cached.
export const loadPublishedRows = unstable_cache(fetchPublishedRows, ["published-video-rows-v2"], { revalidate: 300 });

import { cache } from "react";
import { loadConferences, toSummary, toVideo } from "@/lib/conferences/hub";
import type { ConferenceSummary, ConferenceVideo } from "@/lib/conferences/types";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadPublishedRows } from "@/lib/videos/rows";
import { slugify } from "@/lib/videos/slug";
import { sourceHost, storyParagraph } from "@/lib/videos/text";

export type LibraryVideo = ConferenceVideo & {
  broadcastId: string;
  lead: string;
  sourceUrl: string | null;
  // Null for news that belongs to no conference (TRENDING, FDA decisions...).
  conference: ConferenceSummary | null;
};

export type Specialty = { slug: string; name: string; conferences: ConferenceSummary[]; videos: LibraryVideo[] };

// Every video, newest first.
export const loadLibrary = cache(async (): Promise<LibraryVideo[]> => {
  const [rows, conferences] = await Promise.all([loadPublishedRows(), loadConferences()]);
  const conferenceByVideo = new Map<string, ConferenceSummary>();
  for (const conference of conferences) {
    const summary = toSummary(conference);
    for (const video of conference.videos) conferenceByVideo.set(video.videoId, summary);
  }
  const seen = new Set<string>();
  return [...rows]
    .reverse()
    .filter((row) => !seen.has(row.youtube_video_id) && seen.add(row.youtube_video_id))
    .map((row) => ({
      ...toVideo(row),
      broadcastId: row.id,
      lead: row.lead,
      sourceUrl: row.source_url && sourceHost(row.source_url) ? row.source_url : null,
      conference: conferenceByVideo.get(row.youtube_video_id) ?? null
    }));
});

// Specialties come from the conferences we cover, so each hub has real content.
export const loadSpecialties = cache(async (): Promise<Specialty[]> => {
  const [library, conferences] = await Promise.all([loadLibrary(), loadConferences()]);
  const bySlug = new Map<string, Specialty>();
  for (const conference of conferences) {
    const slug = slugify(conference.specialty);
    const entry = bySlug.get(slug) ?? { slug, name: conference.specialty, conferences: [], videos: [] };
    entry.conferences.push(toSummary(conference));
    bySlug.set(slug, entry);
  }
  for (const video of library) {
    if (video.conference) bySlug.get(slugify(video.conference.specialty))?.videos.push(video);
  }
  return [...bySlug.values()].sort((a, b) => b.videos.length - a.videos.length || a.name.localeCompare(b.name));
});

type Segment = { id: string; script: string | null; risk_flags: string[] | null; citations: { url?: string }[] | null };

// The narration of one video as page paragraphs, plus the sources it cites.
export async function loadStory(broadcastId: string): Promise<{ paragraphs: string[]; sources: string[] }> {
  const supabase = createAdminClient();
  const { data: broadcast, error } = await supabase
    .from("meeting_watch_broadcasts")
    .select("card_ids")
    .eq("id", broadcastId)
    .maybeSingle();
  if (error) throw new Error(`Could not load the video's cards: ${error.message}`);
  const ids = (broadcast?.card_ids ?? []) as string[];
  if (ids.length === 0) return { paragraphs: [], sources: [] };

  const { data: segments, error: segmentError } = await supabase
    .from("segments")
    .select("id,script,risk_flags,citations")
    .in("id", ids);
  if (segmentError) throw new Error(`Could not load the video's script: ${segmentError.message}`);

  const byId = new Map(((segments ?? []) as Segment[]).map((segment) => [segment.id, segment]));
  // card_ids is the spoken order.
  const cards = ids.map((id) => byId.get(id)).filter((segment): segment is Segment => segment !== undefined);
  const paragraphs = cards
    .filter((card) => {
      const flags = card.risk_flags ?? [];
      // Only operator-approved narratives; the closing and disclaimer cards are
      // station boilerplate that is identical on every video.
      return flags.includes("prepared_narrative") && !flags.includes("prepared_closing") && !flags.includes("prepared_disclaimer");
    })
    .map((card) => storyParagraph(card.script ?? ""))
    .filter(Boolean);
  const sources = [...new Set(cards.flatMap((card) => (card.citations ?? []).map((citation) => citation.url ?? "")))].filter(
    (url) => /^https?:\/\//.test(url) && sourceHost(url) !== null
  );
  return { paragraphs, sources };
}

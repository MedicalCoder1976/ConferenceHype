// The channel's public profiles, linked from the site header/footer and from
// every YouTube description (Muse review, Dec 13 2026: no path existed
// between the site, YouTube and X).
export const SITE_URL = "https://conferencehype.com";
export const YOUTUBE_CHANNEL_URL = `https://www.youtube.com/channel/${
  process.env.NEXT_PUBLIC_YOUTUBE_CHANNEL_ID ?? "UCp9ihETXF_55sQIB-vDLvcA"
}`;
export const YOUTUBE_SUBSCRIBE_URL = `${YOUTUBE_CHANNEL_URL}?sub_confirmation=1`;
export const X_PROFILE_URL = "https://x.com/ConferenceHype";

/** Fixed footer appended to every YouTube description we generate. */
export function youtubeDescriptionFooter() {
  return [
    `Every update, by conference: ${SITE_URL}`,
    `Follow on X: ${X_PROFILE_URL}`,
    `Subscribe: ${YOUTUBE_SUBSCRIBE_URL}`
  ];
}

// Shared payload contract for one rendered Short. A single validated JSON
// file matching this shape drives the whole render -- nothing else about
// Composition.tsx needs to change from one Short to the next.
export interface ShortProps {
  meta: {
    slotId: string; // e.g. "2026-12-14-ash-oasis2"
    youtubeTitle: string; // <= 100 chars, YouTube's real title limit
    youtubeDescription: string; // trial summary; disclaimer is appended at upload time, not here
    hashtags: string[]; // include "#Shorts" so YouTube's Shorts shelf picks it up
    relatedVideoTitle: string; // exact title of the long-form video to link in YouTube Studio
    relatedVideoUrl: string; // the long-form video this Short should drive traffic to
  };
  audio: {
    voiceoverText: string; // ~60-85 words, paced for the slide timings below
    sfxHitTimestampsSec: number[]; // default: slide-change moments
  };
  slide1Hook: {
    badgeText: string; // e.g. "ASH 2026 - LATE-BREAKER"
    metricPrefix: string; // "+" | "-" | ""
    metricTarget: number; // e.g. 26 for "+26.5pp"
    metricSuffix: string; // "%" | "pp" | "x"
    headline: string; // e.g. "MRD NEGATIVITY IN UNTREATED MCL"
    footerText: string; // e.g. "OASIS-2 PHASE 2 TRIAL - ASH 2026"
  };
  slide2Chart: {
    eyebrow: string;
    title: string;
    baselineTopLabel: string;
    baselineBarHeightPx: number; // max 360
    baselineBottomLabel: string;
    challengerTopLabel: string;
    challengerBarHeightPx: number; // proportional to baseline
    challengerBottomLabel: string;
    footerText: string;
  };
  slide3Mechanism: {
    eyebrow: string;
    sponsorTag: string;
    title: string;
    description: string;
    footerText: string;
  };
  slide4ClinicalStakes: {
    eyebrow: string;
    tag: string;
    title: string;
    description: string;
    footerText: string;
  };
  slide5QualityOfLife: {
    eyebrow: string;
    tag: string;
    title: string;
    description: string;
    footerText: string;
  };
  slide6Bridge: {
    eyebrow: string;
    title: string;
    description: string;
    ctaText: string; // e.g. "TAP LINKED VIDEO BELOW"
    likeSubscribeText: string; // e.g. "LIKE + SUBSCRIBE"
  };
}

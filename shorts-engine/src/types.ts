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
    // Narration is split per-slide (not one combined block) so the render
    // pipeline can synthesize each line separately, measure its real spoken
    // length, and size that slide's on-screen duration to match -- the
    // chart appears exactly when the voice starts comparing numbers, the
    // mechanism card when the voice explains it, etc., instead of every
    // slide changing on a fixed clock unrelated to what's being said.
    slide1Text: string;
    slide2Text: string;
    slide3Text: string;
    slide4Text: string;
    slide5Text: string;
    slide6Text: string;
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

// render_short.py measures each slide's real synthesized-speech length and
// writes this alongside the authored ShortProps before invoking the
// Remotion CLI -- one entry per slide, in frames at 60fps, including that
// slide's gap buffer. Composition.tsx uses these for each Sequence's actual
// on-screen duration instead of a fixed guess, and Root.tsx sums them for
// the total video length.
export type ShortRenderProps = ShortProps & {
  slideDurationsFrames: [number, number, number, number, number, number];
};

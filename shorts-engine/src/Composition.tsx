import React from "react";
import {
  AbsoluteFill,
  Audio,
  Sequence,
  interpolate,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig
} from "remotion";
import { ShortProps, ShortRenderProps } from "./types";
import { BRAND, FONT_STACK } from "./brand";

// YouTube Shorts UI safe zones (strict). Content must stay clear of the
// camera/search overlay up top and the handle/subscribe/like/share column
// and Related-Video pill down below and to the right.
const SAFE_TOP = 240;
const SAFE_BOTTOM = 430;
const SAFE_LEFT = 68;
const SAFE_RIGHT = 155;

const GridBackground: React.FC = () => {
  const frame = useCurrentFrame();
  const panY = (frame * 0.6) % 80;
  const pulse = 0.85 + 0.15 * Math.sin(frame * 0.04);

  return (
    <AbsoluteFill style={{ backgroundColor: BRAND.ink, overflow: "hidden" }}>
      <div
        style={{
          position: "absolute",
          inset: -200,
          background: `radial-gradient(circle at 50% 38%, ${BRAND.cyan}29 0%, rgba(14,116,144,0.06) 35%, ${BRAND.ink} 72%)`,
          transform: `scale(${pulse})`
        }}
      />
      <div
        style={{
          position: "absolute",
          inset: -80,
          backgroundImage:
            "linear-gradient(to right, rgba(56,189,248,0.07) 1px, transparent 1px), linear-gradient(to bottom, rgba(56,189,248,0.07) 1px, transparent 1px)",
          backgroundSize: "80px 80px",
          transform: `translateY(${panY}px)`
        }}
      />
      <div
        style={{
          position: "absolute",
          inset: 0,
          background: `linear-gradient(180deg, ${BRAND.ink}d9 0%, transparent 18%, transparent 76%, ${BRAND.ink}f2 100%)`
        }}
      />
    </AbsoluteFill>
  );
};

// Small persistent "CONFERENCEHYPE" badge pinned at the top of every slide,
// echoing the red wordmark badge used on every real thumbnail
// (app/api/youtube-thumbnail/route.tsx) so a viewer who already watches the
// long-form broadcasts recognizes the channel instantly.
const Wordmark: React.FC<{ specialtyLabel?: string }> = ({ specialtyLabel }) => (
  <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
    <div
      style={{
        background: BRAND.broadcast,
        color: BRAND.paper,
        borderRadius: 8,
        padding: "8px 16px",
        fontSize: 24,
        fontWeight: 800,
        letterSpacing: 1.5
      }}
    >
      CONFERENCEHYPE
    </div>
    {specialtyLabel ? (
      <div style={{ color: BRAND.cyan, fontSize: 24, fontWeight: 700 }}>{specialtyLabel}</div>
    ) : null}
  </div>
);

// `space-evenly` (not `center`) is the fix for content clustering in the
// middle of the frame with dead space above/below it -- it spreads the
// wordmark and the slide's own content blocks across the entire usable
// safe-zone height instead.
const SafeZoneContainer: React.FC<{ children: React.ReactNode; specialtyLabel?: string }> = ({
  children,
  specialtyLabel
}) => (
  <AbsoluteFill
    style={{
      paddingTop: SAFE_TOP,
      paddingBottom: SAFE_BOTTOM,
      paddingLeft: SAFE_LEFT,
      paddingRight: SAFE_RIGHT,
      display: "flex",
      flexDirection: "column",
      justifyContent: "space-evenly",
      fontFamily: FONT_STACK,
      color: BRAND.paper
    }}
  >
    <Wordmark specialtyLabel={specialtyLabel} />
    <div style={{ display: "flex", flexDirection: "column", gap: 36, flex: 1, justifyContent: "space-evenly" }}>
      {children}
    </div>
  </AbsoluteFill>
);

const Slide1Hook: React.FC<{ data: ShortProps["slide1Hook"] }> = ({ data }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const badgePop = spring({ frame, fps, config: { damping: 14, stiffness: 180 } });
  const counterProgress = interpolate(frame, [4, 42], [0, 1], { extrapolateRight: "clamp" });
  const eased = 1 - Math.pow(1 - counterProgress, 3);
  const metricVal = Math.round(eased * data.metricTarget);
  const titleSlide = spring({ frame: frame - 14, fps, config: { damping: 16, stiffness: 150 } });

  return (
    <SafeZoneContainer>
      <div
        style={{
          alignSelf: "flex-start",
          transform: `scale(${badgePop})`,
          background: `${BRAND.gold}24`,
          border: `2px solid ${BRAND.gold}`,
          borderRadius: 999,
          padding: "16px 32px",
          fontSize: 30,
          fontWeight: 800,
          letterSpacing: 2.5,
          color: BRAND.gold
        }}
      >
        {data.badgeText}
      </div>

      <div>
        <div
          style={{
            fontSize: 232,
            fontWeight: 900,
            lineHeight: 0.95,
            letterSpacing: -6,
            color: BRAND.cyan,
            textShadow: `0 0 60px ${BRAND.cyan}73`
          }}
        >
          {data.metricPrefix}
          {metricVal}
          {data.metricSuffix}
        </div>
        <div
          style={{
            marginTop: 28,
            fontSize: 68,
            fontWeight: 900,
            lineHeight: 1.08,
            letterSpacing: -1,
            color: BRAND.gold,
            opacity: titleSlide,
            transform: `translateY(${(1 - titleSlide) * 35}px)`
          }}
        >
          {data.headline}
        </div>
      </div>

      <div
        style={{
          background: `${BRAND.panel}d9`,
          borderLeft: `6px solid ${BRAND.cyan}`,
          padding: "26px 32px",
          borderRadius: 14,
          fontSize: 34,
          fontWeight: 700,
          color: BRAND.muted
        }}
      >
        {data.footerText}
      </div>
    </SafeZoneContainer>
  );
};

const Slide2Chart: React.FC<{ data: ShortProps["slide2Chart"] }> = ({ data }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const bar1 = spring({ frame: frame - 8, fps, config: { damping: 18 } });
  const bar2 = spring({ frame: frame - 24, fps, config: { damping: 15, stiffness: 120 } });

  return (
    <SafeZoneContainer>
      <div>
        <div style={{ fontSize: 28, fontWeight: 800, color: BRAND.gold, letterSpacing: 2 }}>{data.eyebrow}</div>
        <div style={{ fontSize: 56, fontWeight: 900, lineHeight: 1.1, marginTop: 12, color: BRAND.paper }}>
          {data.title}
        </div>
      </div>

      <div
        style={{
          display: "flex",
          alignItems: "flex-end",
          gap: 40,
          height: 580,
          padding: 40,
          background: `${BRAND.panel}b8`,
          border: `1px solid ${BRAND.muted}33`,
          borderRadius: 28
        }}
      >
        <div style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center" }}>
          <div style={{ fontSize: 38, fontWeight: 800, color: BRAND.muted, marginBottom: 16 }}>
            {data.baselineTopLabel}
          </div>
          <div
            style={{
              width: "100%",
              height: data.baselineBarHeightPx * bar1,
              background: `linear-gradient(180deg, ${BRAND.muted} 0%, ${BRAND.panelSoft} 100%)`,
              borderRadius: 18
            }}
          />
          <div style={{ marginTop: 18, fontSize: 30, fontWeight: 700, textAlign: "center", color: BRAND.muted }}>
            {data.baselineBottomLabel}
          </div>
        </div>

        <div style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center" }}>
          <div
            style={{
              fontSize: 44,
              fontWeight: 900,
              color: BRAND.cyan,
              marginBottom: 16,
              textShadow: `0 0 24px ${BRAND.cyan}80`
            }}
          >
            {data.challengerTopLabel}
          </div>
          <div
            style={{
              width: "100%",
              height: data.challengerBarHeightPx * bar2,
              background: `linear-gradient(180deg, ${BRAND.cyan} 0%, #0284c7 100%)`,
              borderRadius: 18,
              boxShadow: `0 0 40px ${BRAND.cyan}66`
            }}
          />
          <div style={{ marginTop: 18, fontSize: 30, fontWeight: 800, textAlign: "center", color: BRAND.paper }}>
            {data.challengerBottomLabel}
          </div>
        </div>
      </div>

      <div style={{ fontSize: 34, fontWeight: 700, color: BRAND.muted }}>{data.footerText}</div>
    </SafeZoneContainer>
  );
};

const GlassCard: React.FC<{
  borderColor: string;
  tag: string;
  tagColor: string;
  title: string;
  description: string;
  pop: number;
  transformExtra?: string;
}> = ({ borderColor, tag, tagColor, title, description, pop, transformExtra }) => (
  <div
    style={{
      opacity: pop,
      transform: transformExtra ?? `translateY(${(1 - pop) * 40}px)`,
      background: `${BRAND.panel}d9`,
      border: `1px solid ${borderColor}`,
      borderRadius: 28,
      padding: "46px 40px"
    }}
  >
    <div style={{ fontSize: 28, fontWeight: 800, color: tagColor, letterSpacing: 1.5 }}>{tag}</div>
    <div style={{ fontSize: 56, fontWeight: 900, lineHeight: 1.12, marginTop: 14, color: BRAND.paper }}>{title}</div>
    <div style={{ fontSize: 34, color: BRAND.muted, marginTop: 20, lineHeight: 1.35 }}>{description}</div>
  </div>
);

const Slide3Mechanism: React.FC<{ data: ShortProps["slide3Mechanism"] }> = ({ data }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const pop = spring({ frame: frame - 6, fps, config: { damping: 15 } });

  return (
    <SafeZoneContainer>
      <div style={{ fontSize: 28, fontWeight: 800, color: BRAND.gold, letterSpacing: 2 }}>{data.eyebrow}</div>
      <GlassCard
        borderColor={`${BRAND.cyan}59`}
        tag={data.sponsorTag}
        tagColor={BRAND.cyan}
        title={data.title}
        description={data.description}
        pop={pop}
      />
      <div
        style={{
          background: `${BRAND.cyan}2e`,
          borderLeft: `6px solid ${BRAND.cyan}`,
          padding: "26px 32px",
          borderRadius: 14,
          fontSize: 34,
          fontWeight: 700,
          color: BRAND.paper
        }}
      >
        {data.footerText}
      </div>
    </SafeZoneContainer>
  );
};

const Slide4ClinicalStakes: React.FC<{ data: ShortProps["slide4ClinicalStakes"] }> = ({ data }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const pop = spring({ frame: frame - 6, fps, config: { damping: 15 } });

  return (
    <SafeZoneContainer>
      <div style={{ fontSize: 28, fontWeight: 800, color: BRAND.cyan, letterSpacing: 2 }}>{data.eyebrow}</div>
      <GlassCard
        borderColor={`${BRAND.gold}73`}
        tag={data.tag}
        tagColor={BRAND.gold}
        title={data.title}
        description={data.description}
        pop={pop}
        transformExtra={`scale(${0.94 + 0.06 * pop})`}
      />
      <div style={{ fontSize: 34, fontWeight: 800, color: BRAND.muted }}>{data.footerText}</div>
    </SafeZoneContainer>
  );
};

const Slide5QualityOfLife: React.FC<{ data: ShortProps["slide5QualityOfLife"] }> = ({ data }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const pop = spring({ frame: frame - 6, fps, config: { damping: 15 } });

  return (
    <SafeZoneContainer>
      <div style={{ fontSize: 28, fontWeight: 800, color: BRAND.cyan, letterSpacing: 2 }}>{data.eyebrow}</div>
      <div
        style={{
          opacity: pop,
          transform: `translateX(${(1 - pop) * 45}px)`,
          background: `linear-gradient(135deg, ${BRAND.cyan}24 0%, ${BRAND.panel}e6 100%)`,
          border: `1px solid ${BRAND.cyan}66`,
          borderRadius: 28,
          padding: "46px 40px"
        }}
      >
        <div style={{ fontSize: 28, fontWeight: 800, color: BRAND.mint, letterSpacing: 1.5 }}>{data.tag}</div>
        <div style={{ fontSize: 56, fontWeight: 900, lineHeight: 1.12, marginTop: 14, color: BRAND.paper }}>
          {data.title}
        </div>
        <div style={{ fontSize: 34, color: BRAND.muted, marginTop: 20, lineHeight: 1.35 }}>{data.description}</div>
      </div>
      <div style={{ fontSize: 36, fontWeight: 900, color: BRAND.paper }}>{data.footerText}</div>
    </SafeZoneContainer>
  );
};

const Slide6Bridge: React.FC<{ data: ShortProps["slide6Bridge"] }> = ({ data }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const pop = spring({ frame, fps, config: { damping: 14 } });
  const bounce = Math.sin(frame * 0.25) * 14;

  return (
    <SafeZoneContainer>
      <div style={{ fontSize: 28, fontWeight: 800, color: BRAND.gold, letterSpacing: 2.5 }}>{data.eyebrow}</div>

      <div
        style={{
          transform: `scale(${pop})`,
          background: `linear-gradient(135deg, ${BRAND.cyan}29 0%, ${BRAND.panel}eb 100%)`,
          border: `2px solid ${BRAND.cyan}`,
          borderRadius: 30,
          padding: "48px 40px",
          boxShadow: `0 0 60px ${BRAND.cyan}40`
        }}
      >
        <div style={{ fontSize: 58, fontWeight: 900, lineHeight: 1.08, color: BRAND.paper }}>{data.title}</div>
        <div style={{ fontSize: 34, color: BRAND.muted, marginTop: 20, lineHeight: 1.35 }}>{data.description}</div>
      </div>

      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 22 }}>
        <div
          style={{
            background: `${BRAND.mint}29`,
            border: `2px solid ${BRAND.mint}`,
            borderRadius: 999,
            padding: "16px 36px",
            fontSize: 32,
            fontWeight: 800,
            letterSpacing: 1.2,
            color: BRAND.mint
          }}
        >
          {data.likeSubscribeText}
        </div>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", transform: `translateY(${bounce}px)` }}>
          <div style={{ fontSize: 34, fontWeight: 900, color: BRAND.cyan, letterSpacing: 1.5 }}>{data.ctaText}</div>
          <div style={{ fontSize: 60, fontWeight: 900, color: BRAND.cyan, lineHeight: 1 }}>&#8595; &#8595; &#8595;</div>
        </div>
      </div>
    </SafeZoneContainer>
  );
};

// Small trailing silence after each slide's own narration ends but before
// the next slide's audio starts, baked into slideDurationsFrames by
// render_short.py -- this component just trusts whatever duration it's
// given per slide and plays that slide's own narration clip inside it.
function cumulativeOffsets(durations: readonly number[]): number[] {
  const offsets: number[] = [];
  let total = 0;
  for (const duration of durations) {
    offsets.push(total);
    total += duration;
  }
  return offsets;
}

export const ConferenceHypeShort: React.FC<ShortRenderProps> = (props) => {
  const [d1, d2, d3, d4, d5, d6] = props.slideDurationsFrames;
  const [f1, f2, f3, f4, f5, f6] = cumulativeOffsets(props.slideDurationsFrames);

  return (
    <AbsoluteFill>
      <GridBackground />
      <Audio src={staticFile("sfx.wav")} volume={0.65} />

      <Sequence from={f1} durationInFrames={d1}>
        <Audio src={staticFile("vo_slide1.mp3")} volume={1.0} />
        <Slide1Hook data={props.slide1Hook} />
      </Sequence>
      <Sequence from={f2} durationInFrames={d2}>
        <Audio src={staticFile("vo_slide2.mp3")} volume={1.0} />
        <Slide2Chart data={props.slide2Chart} />
      </Sequence>
      <Sequence from={f3} durationInFrames={d3}>
        <Audio src={staticFile("vo_slide3.mp3")} volume={1.0} />
        <Slide3Mechanism data={props.slide3Mechanism} />
      </Sequence>
      <Sequence from={f4} durationInFrames={d4}>
        <Audio src={staticFile("vo_slide4.mp3")} volume={1.0} />
        <Slide4ClinicalStakes data={props.slide4ClinicalStakes} />
      </Sequence>
      <Sequence from={f5} durationInFrames={d5}>
        <Audio src={staticFile("vo_slide5.mp3")} volume={1.0} />
        <Slide5QualityOfLife data={props.slide5QualityOfLife} />
      </Sequence>
      <Sequence from={f6} durationInFrames={d6}>
        <Audio src={staticFile("vo_slide6.mp3")} volume={1.0} />
        <Slide6Bridge data={props.slide6Bridge} />
      </Sequence>
    </AbsoluteFill>
  );
};

import React from "react";
import { Composition } from "remotion";
import { ConferenceHypeShort } from "./Composition";
import { ShortProps } from "./types";
import defaultContent from "../content/2026-12-14-ash-oasis2.json";

const FPS = 60;
const NOMINAL_DURATION_FRAMES = 1560; // 26.0s at 60fps, the un-stretched 6-slide total

// render_short.py measures the actual synthesized vo.mp3 length and writes
// it here (in frames) before invoking the Remotion CLI, so a voiceover that
// runs long or short doesn't get cut off or leave dead air -- only slide 6
// (the CTA bridge) stretches or shrinks to absorb the difference; slides 1-5
// keep their designed timing. Falls back to the nominal 26s when no
// measured duration is supplied (e.g. opening the Remotion Studio preview).
type RenderProps = ShortProps & { audioDurationFrames?: number };

export const RemotionRoot: React.FC = () => {
  return (
    <Composition
      id="ConferenceHypeShort"
      component={ConferenceHypeShort}
      fps={FPS}
      width={1080}
      height={1920}
      durationInFrames={NOMINAL_DURATION_FRAMES}
      defaultProps={defaultContent as unknown as RenderProps}
      calculateMetadata={async ({ props }) => {
        const measured = (props as RenderProps).audioDurationFrames;
        const bufferFrames = Math.round(0.75 * FPS); // 0.75s trailing buffer after the VO ends
        const durationInFrames = measured
          ? Math.max(NOMINAL_DURATION_FRAMES, measured + bufferFrames)
          : NOMINAL_DURATION_FRAMES;
        return { durationInFrames };
      }}
    />
  );
};

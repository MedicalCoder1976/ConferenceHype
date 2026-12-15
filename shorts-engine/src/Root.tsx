import React from "react";
import { Composition } from "remotion";
import { ConferenceHypeShort } from "./Composition";
import { ShortRenderProps } from "./types";
import defaultContent from "../content/2026-12-14-ash-oasis2.json";

const FPS = 60;
// Even split used only as a Remotion Studio preview fallback when no real
// render-props file (with measured per-slide audio lengths) is supplied.
const FALLBACK_SLIDE_DURATIONS_FRAMES: ShortRenderProps["slideDurationsFrames"] = [260, 260, 260, 260, 260, 260];
const NOMINAL_DURATION_FRAMES = FALLBACK_SLIDE_DURATIONS_FRAMES.reduce((a, b) => a + b, 0);

const defaultProps: ShortRenderProps = {
  ...(defaultContent as unknown as ShortRenderProps),
  slideDurationsFrames: FALLBACK_SLIDE_DURATIONS_FRAMES
};

export const RemotionRoot: React.FC = () => {
  return (
    <Composition
      id="ConferenceHypeShort"
      component={ConferenceHypeShort}
      fps={FPS}
      width={1080}
      height={1920}
      durationInFrames={NOMINAL_DURATION_FRAMES}
      defaultProps={defaultProps}
      calculateMetadata={async ({ props }) => {
        const durations = (props as ShortRenderProps).slideDurationsFrames ?? FALLBACK_SLIDE_DURATIONS_FRAMES;
        const durationInFrames = durations.reduce((total, frames) => total + frames, 0);
        return { durationInFrames };
      }}
    />
  );
};

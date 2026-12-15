// Same values as COLORS in lib/broadcast/evidenceDashboard.ts and
// app/api/youtube-thumbnail/route.tsx in the main app -- kept as a literal
// copy, not an import, because shorts-engine is a deliberately standalone
// Remotion project (its own package.json/Chromium toolchain) and must not
// depend on the Next.js app. If the brand palette changes there, update it
// here too.
export const BRAND = {
  ink: "#111722",
  panel: "#1b2434",
  panelSoft: "#222d40",
  paper: "#f8f4eb",
  muted: "#aeb8ca",
  broadcast: "#f4483a",
  cyan: "#35c5d8",
  mint: "#49d39e",
  gold: "#ffbd45"
};

export const FONT_STACK = "Arial, Helvetica, sans-serif";

// Mirrors lib/generation/disclaimers.ts's broadcastDisclaimer. Kept short in
// speech because the Short's full narration budget is ~60-85 words; the
// complete canonical disclaimer goes in the YouTube description instead
// (scripts/upload-short.ts in the main repo appends it there).
export const SHORT_SPOKEN_DISCLAIMER =
  "ConferenceHype is AI commentary only, not medical advice.";

// Turns stored broadcast text into page text. Pure, so scripts/verify-seo.ts
// can test it.

// Spoken-only lines that make no sense on a page: subscribe prompts, "our last
// video" bridges and pointers to the YouTube description.
const SPOKEN_ONLY = [
  /\b(?:hit the like button|like this video|please like|subscribe (?:to|for|now)|and subscribe)\b/i,
  /\bour last (?:video|update|story)\b/i,
  /\blinks to every (?:earlier|previous) update\b/i,
  /\bin the description\b/i,
  /\bthis presentation was picked up and developed by AI\b/i,
  /\bthis is not medical advice\b/i,
  /\bconsult a qualified clinician\b/i
];

// Splits on sentence ends only when a capital, digit or quote follows, so
// "HR 0.40" and "vs. placebo" stay whole.
function sentences(text: string) {
  return text.split(/(?<=[.!?]["”']?)\s+(?=["“']?[A-Z0-9])/);
}

export function storyParagraph(script: string) {
  return sentences(script.replace(/\s+/g, " ").trim())
    .filter((sentence) => !SPOKEN_ONLY.some((pattern) => pattern.test(sentence)))
    .join(" ")
    .trim();
}

// Early videos got a template description that says nothing about the story.
// Dropping it lets the page fall back to the story's own first paragraph.
const BOILERPLATE_LEAD = /^(?:The findings, limitations, and clinical implications from|A ConferenceHype narrated story about)\b/i;

// The first part of a YouTube description, before sources, previous-update
// links and channel footers.
export function descriptionLead(description: string) {
  const lead = description
    .split(/\n\s*(?:(?:primary )?sources?:|previous updates:|every update|follow on x|subscribe:)/i)[0]
    .replace(/https?:\/\/\S+/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return BOILERPLATE_LEAD.test(lead) ? "" : lead;
}

// Cuts at a word boundary, for meta descriptions.
export function clampText(value: string, maxLength = 158) {
  const text = value.replace(/\s+/g, " ").trim();
  if (text.length <= maxLength) return text;
  const cut = text.slice(0, maxLength - 1);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), 1)).replace(/[\s,;:.–-]+$/, "")}…`;
}

export function sourceHost(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}

// Offline checks for the public site's URL, text and XML helpers.
import assert from "node:assert/strict";
import { breadcrumbLd, pageMetadata, videoLd } from "../lib/seo/site";
import { escapeXml } from "../lib/seo/xml";
import { slugify, videoIdFromSlug, videoPath, videoSlug } from "../lib/videos/slug";
import { clampText, descriptionLead, storyParagraph } from "../lib/videos/text";

// Every id must survive the round trip, including ids with "-" and "_".
for (const videoId of ["ZnHdoRRjqT8", "-sh31SpJAE4", "L-ftvyzwwQU", "_kkCoirJDtM", "abc-def-gh-"]) {
  const slug = videoSlug({ videoId, title: "TRENDING: Roche's Wilserdly Cuts Breast Cancer Return 30%, First New Hormone Pill in 20 Years" });
  assert.equal(videoIdFromSlug(slug), videoId, slug);
  assert.match(slug, /^trending-roches-wilserdly-cuts-/);
}
assert.equal(videoPath({ videoId: "ZnHdoRRjqT8", title: "???" }), "/videos/ZnHdoRRjqT8");
assert.equal(videoIdFromSlug("ZnHdoRRjqT8"), "ZnHdoRRjqT8");
assert.equal(videoIdFromSlug("no-such-page"), null);
assert.equal(slugify("Biotech & Pharma Industry"), "biotech-and-pharma-industry");
assert.ok(slugify("word ".repeat(60)).length <= 70);

assert.equal(
  storyParagraph("A trial is under way. If you learnt something new today please hit the like button and subscribe to the channel. On January 28, Insmed is due an answer."),
  "A trial is under way. On January 28, Insmed is due an answer."
);
assert.equal(storyParagraph("Our last video focused on TROP2. Links to every earlier update are in the description."), "");
const numbers = "The hazard ratio was 0.70 vs. placebo. In all, 92.4 percent were alive.";
assert.equal(storyParagraph(numbers), numbers);

assert.equal(descriptionLead("Five decisions are due.\nPrimary source: https://a.com\nPrevious updates:\n- X: https://b.com"), "Five decisions are due.");
assert.equal(descriptionLead("One line."), "One line.");
assert.equal(descriptionLead("The findings, limitations, and clinical implications from X, explained."), "");
assert.equal(storyParagraph("For more like this, subscribe now. Next, the data."), "Next, the data.");
assert.ok(clampText("word ".repeat(80)).length <= 158);
assert.equal(clampText("Short."), "Short.");
assert.equal(escapeXml(`J&J's <"x">\u0007`), "J&amp;J&apos;s &lt;&quot;x&quot;&gt;");

const metadata = pageMetadata({ title: "T", description: "D", path: "/videos" });
assert.equal(metadata.alternates?.canonical, "/videos");
assert.equal((breadcrumbLd([{ name: "Home", path: "/" }]).itemListElement[0] as { item: string }).item, "https://conferencehype.com/");
assert.equal(
  videoLd({ title: "T", description: "D", path: "/videos/x", videoId: "ZnHdoRRjqT8", publishedAt: "2026-12-24T00:45:47.629478+00:00", thumbnails: [] }).uploadDate,
  "2026-12-24T00:45:47.629Z"
);
console.log("SEO checks passed.");

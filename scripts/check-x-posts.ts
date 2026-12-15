// Quality gate for X posts, run before anything is posted or scheduled.
//
//   npx tsx scripts/check-x-posts.ts <file> [<file> ...]
//
// Files: our docs/x-posts/*.md (posts in ```text blocks) or the marathon's
// grok/x-posts/<date>/<block>.json (draft_posts + grok.scheduled_posts).
// Exit 1 if any post fails. Nothing is posted.
//
// Why (Muse review, Dec 13-14 2026):
//  - a Truqap/AstraZeneca post carried an Inluriyo/Lilly video card;
//  - "Update 47" was sold with three different headlines, one of them a
//    drug that is not in the video;
//  - two "live now" posts for the same broadcast went out a minute apart.
//
// Checks, per post:
//  1. <= 280 characters, each link counted as 23 (X's t.co length).
//  2. Every YouTube link resolves (public oEmbed, no key).
//  3. Headline match (CHECK, printed for a person; descriptions do not name
//     every item, so it cannot fail a post on its own): the drug, trial and
//     company names in the post should appear in the video's title or
//     description. Marathon/live event links are skipped (generic title).
//  4. "<Meeting> <Year> ... Update N" in the post must equal the video's N.
// Per file:
//  5. At most one post per marathon block file (draft_posts + scheduled).
//  6. Two scheduled posts linking the same video less than 60 minutes apart.
// Warning only: both #ASH26 and #ASH2026 style tags in the same file.
import { readFileSync } from "node:fs";
import path from "node:path";

type Post = { text: string; where: string; sendAt?: string };

const URL_PATTERN = /https?:\/\/\S+/g;
const YOUTUBE_ID = /(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/live\/|youtube\.com\/shorts\/)([A-Za-z0-9_-]{11})/;

export function xLength(text: string) {
  return Array.from(text.replace(URL_PATTERN, "x".repeat(23))).length;
}

// Words that say nothing about which study a post is about.
const GENERIC = new Set(
  (
    "ash eha esmo asco sabcs aacr acc aha ada idweek rsna live update updates preview abstracts released conferencehype " +
    "marathon broadcast hematology oncology cancer trial trials study studies phase patients pts results data drug drugs " +
    "response rate rates months month year years survival overall free progression median vs versus with without and the for " +
    "from that this into after before over under more less than new first early late our follow subscribe youtube learn " +
    "something today watch live now abstract presented meeting annual society american congress clears cuts hits shows doubles " +
    "lower higher risk time combo combination therapy treatment relapsed refractory small large lung breast blood disease"
  ).split(" ")
);

export function terms(text: string) {
  const cleaned = text
    .replace(URL_PATTERN, " ")
    .replace(/[@#][\w]+/g, " ")
    .replace(/[’']s\b/g, "")
    .toLowerCase();
  return new Set(
    (cleaned.match(/[a-z0-9][a-z0-9-]*[a-z0-9]/g) ?? [])
      .map((term) => term.replace(/^-+|-+$/g, ""))
      // "EXCALIBER-RRMM" in a description must also match a post's bare "EXCALIBER"
      .flatMap((term) => (term.includes("-") ? [term, ...term.split("-")] : [term]))
      .filter((term) => term.length >= 4 && !GENERIC.has(term) && !/^\d+$/.test(term))
  );
}

/**
 * The names a post is about: capitalized words and codes (Truqap, NXC-201,
 * RALLY-MF, AstraZeneca), not ordinary words like "plus", "longer" or
 * "tumor-reactive".
 * The leading "<Meeting> <Year> LIVE Update N:" label and tags are ignored.
 */
export function nameTerms(text: string) {
  const body = text
    .replace(/^[^:\n]{0,60}\bUpdate\s+\d+:/i, " ")
    .replace(URL_PATTERN, " ")
    .replace(/[@#][\w]+/g, " ")
    .replace(/[’']s\b/g, "");
  const names = (body.match(/[A-Za-z0-9][A-Za-z0-9-]*[A-Za-z0-9]/g) ?? []).filter(
    (token) =>
      (/^[A-Z]/.test(token) || /\d/.test(token)) &&
      // measurements and ranges such as 4-yr, 12-mo, 50mg, 9-10 are not names
      !/^\d+(?:-?[a-z]{1,3})$/i.test(token) &&
      !/^[\d-]+$/.test(token)
  );
  return new Set([...names].map((token) => token.toLowerCase()).filter((term) => term.length >= 4 && !GENERIC.has(term) && !/^\d+$/.test(term)));
}

export function updateNumber(text: string) {
  return text.match(/\bUpdate\s+(\d+)\b/i)?.[1];
}

type VideoInfo = { title: string; description: string };
const videoCache = new Map<string, Promise<VideoInfo | null>>();

async function fetchWithRetry(url: string) {
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(15_000) });
      if (response.ok) return response;
      if (response.status === 404 || response.status === 401 || response.status === 403) return null;
    } catch {
      // retry
    }
    await new Promise((resolve) => setTimeout(resolve, attempt * 2_000));
  }
  return null;
}

/** Title from oEmbed; description from the public watch page (best effort). */
async function videoInfo(videoId: string) {
  if (!videoCache.has(videoId)) {
    videoCache.set(
      videoId,
      (async () => {
        const watchUrl = `https://www.youtube.com/watch?v=${videoId}`;
        const oembed = await fetchWithRetry(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(watchUrl)}`);
        const title = oembed ? ((await oembed.json()) as { title?: string }).title : undefined;
        if (!title) return null;
        let description = "";
        const page = await fetchWithRetry(watchUrl);
        const raw = page ? (await page.text()).match(/"shortDescription":"((?:[^"\\]|\\.)*)"/)?.[1] : undefined;
        if (raw) {
          try {
            description = JSON.parse(`"${raw}"`) as string;
          } catch {
            description = raw;
          }
        }
        return { title, description };
      })()
    );
  }
  return videoCache.get(videoId)!;
}

function postsFromFile(file: string): { posts: Post[]; marathonBlock: boolean } {
  const raw = readFileSync(file, "utf8");
  if (file.endsWith(".json")) {
    const data = JSON.parse(raw) as {
      draft_posts?: string[];
      grok?: { scheduled_posts?: { text?: string; send_at_et?: string }[] };
    };
    const scheduled = (data.grok?.scheduled_posts ?? []).filter((post) => post.text);
    // Once Grok has scheduled, its posts replace the drafts.
    const posts: Post[] = scheduled.length
      ? scheduled.map((post, i) => ({ text: post.text!, sendAt: post.send_at_et, where: `scheduled_posts[${i}]` }))
      : (data.draft_posts ?? []).map((text, i) => ({ text, where: `draft_posts[${i}]` }));
    return { posts, marathonBlock: true };
  }
  const posts = [...raw.matchAll(/```text\r?\n([\s\S]*?)\r?\n```/g)].map((match, i) => ({
    text: match[1].trim(),
    where: `post ${i + 1}`
  }));
  return { posts, marathonBlock: false };
}

export async function checkPost(post: Post, label = "") {
  const problems: string[] = [];
  const length = xLength(post.text);
  if (length > 280) problems.push(`${length} characters (max 280, links count 23)`);
  for (const url of post.text.match(URL_PATTERN) ?? []) {
    const id = url.match(YOUTUBE_ID)?.[1];
    if (!id) continue;
    const video = await videoInfo(id);
    if (!video) {
      problems.push(`YouTube link ${id} does not resolve (private, deleted or mistyped)`);
      continue;
    }
    const { title } = video;
    if (/Marathon Broadcast/i.test(title)) continue;
    // A Story covers several abstracts and each post may lead with a different
    // one, so match against the title AND the description, which names every
    // item. A post about another company's drug shares nothing with either.
    const videoTerms = terms(`${title} ${video.description}`);
    const names = [...nameTerms(post.text)];
    const shared = names.filter((term) => videoTerms.has(term));
    // A post naming things that appear nowhere in its video's title or
    // description may be on the wrong video (the Truqap post on an Inluriyo
    // card). Descriptions do not spell out every item, so this cannot be
    // certain: it is printed as CHECK for a person to look at, not a failure.
    if (names.length && shared.length === 0) {
      console.log(`CHECK ${label} ${post.where}: names ${names.slice(0, 4).join(", ")}, none found in its video "${title}". Open the link and confirm.`);
    }
    const postNumber = updateNumber(post.text);
    const titleNumber = updateNumber(title);
    if (postNumber && titleNumber && postNumber !== titleNumber) {
      problems.push(`says Update ${postNumber} but the video is Update ${titleNumber}`);
    }
  }
  return problems;
}

async function main() {
  const files = process.argv.slice(2);
  if (!files.length) {
    console.error("Usage: npx tsx scripts/check-x-posts.ts <file.md|file.json> [...]");
    process.exit(2);
  }
  let failures = 0;
  for (const file of files) {
    const { posts, marathonBlock } = postsFromFile(file);
    const label = path.basename(file);
    if (!posts.length) {
      console.log(`WARN ${label}: no posts found`);
      continue;
    }
    if (marathonBlock && posts.length > 1) {
      failures += 1;
      console.log(`FAIL ${label}: ${posts.length} posts for one block (max 1)`);
    }
    const timed = posts
      .filter((post) => post.sendAt && !Number.isNaN(Date.parse(post.sendAt.replace(" ", "T"))))
      .map((post) => ({ post, at: Date.parse(post.sendAt!.replace(" ", "T")), ids: [...post.text.matchAll(new RegExp(YOUTUBE_ID.source, "g"))].map((match) => match[1]) }));
    for (let i = 0; i < timed.length; i += 1) {
      for (let j = i + 1; j < timed.length; j += 1) {
        const sameVideo = timed[i].ids.some((id) => timed[j].ids.includes(id));
        if (sameVideo && Math.abs(timed[i].at - timed[j].at) < 60 * 60_000) {
          failures += 1;
          console.log(`FAIL ${label}: ${timed[i].post.where} and ${timed[j].post.where} link the same video < 60 min apart`);
        }
      }
    }
    const shortTags = new Set(posts.flatMap((post) => post.text.match(/#[A-Za-z]+\d{2}\b/g) ?? []));
    const longTags = new Set(posts.flatMap((post) => post.text.match(/#[A-Za-z]+20\d{2}\b/g) ?? []));
    if (shortTags.size && longTags.size) {
      console.log(`WARN ${label}: mixes ${[...shortTags, ...longTags].join(" ")}; pick one meeting hashtag style`);
    }
    for (const post of posts) {
      const problems = await checkPost(post, label);
      if (problems.length) {
        failures += 1;
        console.log(`FAIL ${label} ${post.where}: ${problems.join("; ")}`);
      } else {
        console.log(`ok   ${label} ${post.where} (${xLength(post.text)} chars)`);
      }
    }
  }
  if (failures) {
    console.log(`\n${failures} problem(s). Fix them before posting.`);
    process.exit(1);
  }
  console.log("\nAll posts passed.");
}

if (process.argv[1] && path.basename(process.argv[1]).startsWith("check-x-posts")) {
  void main();
}

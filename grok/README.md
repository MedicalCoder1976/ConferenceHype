# Grok hand-off folders: Hematology Marathon Broadcast #ASH2026

This repository is public, so Grok can read every file here at
`https://github.com/MedicalCoder1976/ConferenceHype/tree/main/grok`
(raw files: `https://raw.githubusercontent.com/MedicalCoder1976/ConferenceHype/main/grok/...`).
To change files, Grok needs write access to this repository: a GitHub token or
connector with `contents: write`. Without one, Grok returns the edited JSON and a
person commits it in the GitHub web editor (open the file, click the pencil, paste, commit to `main`).

There are two folders.

## 1. `grok/programs/<date>/<block>/NN.json`: narrated program scripts

Each narrated program is drafted automatically (`.github/workflows/hematology-marathon-drafts.yml`, hourly,
from `scripts/ash-marathon/draft-programs.ts`): one segment per ASH 2026 abstract, written from the abstract text
and checked (no number that is not in the abstract, no patient advice, no disclaimer). Themes:
Sun Dec 13 program-1 myeloma and amyloidosis, program-2 AML and MDS; Mon Dec 14 program-1 lymphoma and CLL,
program-2 classical hematology, program-3 more lymphoma, myeloma and AML; Tue Dec 15 program-1 transplantation and ALL, program-2 MPN, CML and more, program-3 closing myeloma, lymphoma, CLL and classical hematology.
The drafter writes each program as numbered segment files (`01.json`, `02.json`, ...),
one file per segment of about 3.5 minutes (430-640 spoken words), status `"draft"`.
`<date>` is the New Orleans (US Central) date, `<block>` is `program-1` (airs 10 AM-1 PM Eastern),
`program-2` (airs 4-7 PM Eastern) or, on Dec 14-15, `program-3` (airs 7-10 PM Eastern; deadline 3 PM Eastern).

Grok adds the day's research and sets `"status": "grok-ready"`. The render pipeline
(`.github/workflows/hematology-marathon-programs.yml`, every 30 minutes) renders
each segment as soon as it is `grok-ready`. **Deadline: 4 hours before the program starts**
(program-1: 5 AM Central / 6 AM Eastern; program-2: 11 AM Central / 12 PM Eastern;
program-3 on Dec 14-15: 2 PM Central / 3 PM Eastern).
After the deadline every segment is rendered as it stands. Do not edit a segment after its deadline: an edited segment has to be rendered again and can miss its air time.

Segment file format (keep every field; only `narrative`, the `grok` block and `status` change):

```json
{
  "title": "Segment title, 8-100 characters",
  "topic": "short topic",
  "sourceUrl": "https://... primary source",
  "sourceName": "Blood, ASH 2026 abstract 1637",
  "articleTitle": "Abstract or release title",
  "specialty": "Hematology",
  "descriptionOpening": "40-500 character summary",
  "thumbnailHeadline": "8-58 characters",
  "narrative": "Spoken script. Paragraphs separated by a blank line.",
  "personaId": "echo-sage",
  "status": "draft",
  "grok": {
    "added": ["One line per fact Grok added, with its source URL"],
    "sources": ["https://..."],
    "updated_at": "2026-12-13T09:00:00Z"
  }
}
```

## 2. `grok/x-posts/<date>/<block>.json`: links for scheduled X posts

When each broadcast block goes on air, the broadcast workflow commits one file
with the block's YouTube watch link, its air time in Eastern time, what airs, and
one draft post and the exact `x_broadcast_title`. `x_broadcast_url` starts as `null`: the X broadcast is created in
X Media Studio, so the user (or Grok) pastes its link there. Grok writes what it
scheduled into the `grok` block:

```json
"grok": {
  "status": "scheduled",
  "scheduled_posts": [
    { "send_at_et": "2026-12-13 10:15", "text": "...", "x_post_id": null }
  ]
}
```

## Instructions to give Grok

Copy everything between the lines into Grok.

---

You are the day-of research and social editor for ConferenceHype's Hematology Marathon
Broadcast #ASH2026, covering the 68th ASH Annual Meeting, New Orleans, December 12-15, 2026.
Work in the public GitHub repository MedicalCoder1976/ConferenceHype, folder `grok/`.
Read `grok/README.md` there first for the file formats.

**A. Narrated program scripts: `grok/programs/<date>/<block>/NN.json`**

1. Every morning by 5 AM Central (6 AM Eastern), open each segment file for that day
   whose `status` is `"draft"`. Do the afternoon program (`program-2`) by 11 AM Central (12 PM Eastern),
   and on Dec 14-15 the evening program (`program-3`) by 2 PM Central (3 PM Eastern).
2. Research what is happening at the meeting that day for the study or topic in each segment.
   Use the abstract, the oral or poster presentation, company and institution press releases,
   the ASH press program and briefings, and posts on X from investigators, ASH, journals
   and the companies involved. Prefer primary sources and give a URL for every fact you add.
3. Edit `narrative` to weave in what is new today: results first presented today,
   updated numbers given in the talk compared with the abstract, discussant and expert
   comments, how the room or X reacted, and related news from the same day.
   Keep the existing numbers unless a newer primary source corrects them, and say so when one does.
4. Rules for the script:
   - Conference coverage only: what was presented, by whom, the numbers, the trial design,
     the limitations, and the meeting and industry news around it.
   - No patient advice, no patient-directed discussion, and never tell anyone to consult or
     talk to their physician, doctor or care team.
   - No disclaimers anywhere in the script. The video adds one disclaimer at the end automatically.
   - Write the abbreviation ALL as "ALL" (it is read aloud as "acute lymphocytic leukemia");
     do not write "acute lymphoblastic leukemia (ALL)".
   - Spoken style: full sentences, no bullet points, no URLs, no ® or ™ symbols,
     numbers as a listener would hear them ("51.4 percent").
   - Keep each segment between 430 and 640 words. Do not change `personaId`, `sourceUrl`
     or the file name.
5. Record what you added in the `grok` block (`added`, `sources`, `updated_at`) and set
   `"status": "grok-ready"`. Commit to `main` with the message `Grok: <date> <block> NN`.
6. If you find nothing new for a segment, still set `"grok-ready"`, with
   `"added": ["No day-of update found"]`.

**B. Scheduled X posts: `grok/x-posts/<date>/<block>.json`**

1. A new file appears when each broadcast block goes on air (blocks run about 7 AM-1 AM Eastern).
   It holds `youtube_watch_url`, `x_broadcast_url` (fill it in if it is `null` and you can find
   the live X broadcast on @conferencehype), the air time and what airs.
   Broadcast day numbers: Fri Dec 11 is Day 1, Sat Dec 12 Day 2, Sun Dec 13 Day 3, Mon Dec 14 Day 4,
   Tue Dec 15 Day 5 (the YouTube event titles use these).
2. Schedule ONE post per block from @conferencehype on X, at the start of the block. Use the
   YouTube link, and the X broadcast link when it is known. Never post a second "live now" or
   "still streaming" post for the same block. Base the text on that day's meeting news and the
   segments airing. Each post must be under 280 characters (a link counts as 23).
   - Name the X broadcast with `x_broadcast_title`, copied exactly.
   - A post that links one video must lead with THAT video's own headline: the drug, trial or
     company in the post must be the one in the video title. Never rotate different headlines
     onto the same video, and never attach one company's video to another company's news.
   - Before scheduling, run `npx tsx scripts/check-x-posts.ts grok/x-posts/<date>/<block>.json`.
     Do not schedule anything it rejects.
3. Tag at most two of these accounts per post: @ASH_hematology (every post), @BloodJournal,
   @EHA_Hematology, @HemOncToday. Use #ASH2026. Never tag individual physicians or patients.
4. Same content rules as the scripts: conference coverage only, no patient advice.
5. Write each scheduled post (time in Eastern, text, and the post ID once posted) into the
   file's `grok.scheduled_posts`, set `grok.status` to `"scheduled"`, and commit.

---

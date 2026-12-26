import { spawn } from "node:child_process";
import { rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import OpenAI from "openai";
import { env } from "@/lib/env";
import type { Persona } from "@/lib/types";
import { cleanNarrationText, assertCleanNarration } from "@/lib/media/narrationText";

// Convert Roman numerals to digits so TTS doesn't read "eye-eye-eye" instead of "three".
// Context-aware for Stage/Phase/Type/Grade/Arm/Line (catches I–XII after those words).
// Safe standalone replacements for multi-char forms that have no other meaning (II, III,
// VI, VII, VIII, IX). Leaves standalone I (pronoun), IV (intravenous), V, X alone.
function expandRomanNumerals(text: string): string {
  const contextWords = "stage|phase|type|grade|arm|line|tier|class|part";
  const romanMap: Record<string, string> = {
    XII: "12", XI: "11", X: "10", IX: "9", VIII: "8",
    VII: "7", VI: "6", V: "5", IV: "4", III: "3", II: "2", I: "1"
  };
  // Roman numeral immediately followed by a staging-suffix letter (cancer
  // staging notation: Stage IA, IB, IC, IIA, IIB, IIIA, IVA, IVB...) --
  // must run before the \b-anchored rules below, since \b never matches
  // inside a single token like "IIA" (no boundary between "II" and "A").
  // "IA" -> "1 A" so Kokoro reads it as "one A", not letter-by-letter.
  let out = text.replace(
    /\b(XII|XI|X|IX|VIII|VII|VI|V|IV|III|II|I)([A-C])\b/g,
    (_m, roman: string, letter: string) => `${romanMap[roman]} ${letter}`
  );
  // After a context word: replace I–XII
  out = out.replace(
    new RegExp(`\\b(${contextWords})\\s+(XII|XI|X|IX|VIII|VII|VI|V|IV|III|II|I)\\b`, "gi"),
    (_m, prefix: string, roman: string) => `${prefix} ${romanMap[roman.toUpperCase()]}`
  );
  // Standalone multi-char Roman numerals that are unambiguous
  out = out
    .replace(/\bXII\b/g, "12")
    .replace(/\bXI\b/g, "11")
    .replace(/\bVIII\b/g, "8")
    .replace(/\bVII\b/g, "7")
    .replace(/\bVI\b/g, "6")
    .replace(/\bIX\b/g, "9")
    .replace(/\bIII\b/g, "3")
    .replace(/\bII\b/g, "2");
  return out;
}

function acronymLetters(value: string) {
  return value.replace(/[^A-Z0-9]/g, "");
}

function phraseInitials(value: string) {
  return value.split(/[^A-Za-z0-9]+/).filter(Boolean).map((word) => word[0]?.toUpperCase() ?? "").join("");
}

function escapeRegExp(value: string) {
  return value.replace(/[\^$.*+?()[\]{}|]/g, "\\$&");
}

export function extractSpokenAbbreviationDefinitions(context: string) {
  const definitions = new Map<string, string>();
  const preceding = /\(([A-Z][A-Z0-9-]{1,9})\)/g;
  for (const match of context.matchAll(preceding)) {
    const abbreviation = match[1];
    const prefix = context.slice(Math.max(0, (match.index ?? 0) - 160), match.index);
    const words = prefix.trim().replace(/[,:;]+$/, "").split(/\s+/);
    for (let length = 2; length <= Math.min(10, words.length); length += 1) {
      const phrase = words.slice(-length).join(" ");
      if (phraseInitials(phrase) === acronymLetters(abbreviation)) {
        definitions.set(abbreviation, phrase);
        break;
      }
    }
  }
  const following = /\b([A-Z][A-Z0-9-]{1,9})\s*\(([^()\r\n]{3,120})\)/g;
  for (const match of context.matchAll(following)) {
    if (phraseInitials(match[2]) === acronymLetters(match[1])) definitions.set(match[1], match[2]);
  }
  return definitions;
}

function expandDefinedAbbreviations(script: string, definitions: ReadonlyMap<string, string>) {
  let output = script;
  for (const [abbreviation, fullForm] of definitions) {
    const escapedAbbreviation = escapeRegExp(abbreviation);
    const escapedFullForm = escapeRegExp(fullForm);
    output = output
      .replace(new RegExp("\\b" + escapedFullForm + "\\s*\\(\\s*" + escapedAbbreviation + "\\s*\\)", "gi"), fullForm)
      .replace(new RegExp("\\b" + escapedAbbreviation + "\\s*\\(\\s*" + escapedFullForm + "\\s*\\)", "gi"), fullForm);
    // Standalone uppercase MI and ESC are fixed clinical initialisms in
    // narration and must be spoken letter-by-letter, even when the source
    // supplies a parenthetical definition.
    // Keep the full phrase at its parenthetical definition above, then leave
    // later MI tokens for the pronunciation rule below.
    if (abbreviation !== "MI" && abbreviation !== "ESC") {
      output = output.replace(new RegExp("\\b" + escapedAbbreviation + "\\b", "g"), fullForm);
    }
  }
  return output;
}
// PubMed/NLM structured-abstract labels (Background, Methods, Results...)
// arrive ALL CAPS straight from the source XML's `Label` attribute
// (see abstractParts in lib/sources/pubmed.ts). Kokoro's G2P treats
// unrecognized ALL-CAPS tokens as abbreviations and spells them out
// letter-by-letter instead of reading them as words -- confirmed empirically
// 2026-07-06 for "METHODS". Must run before the colon-to-comma rule below,
// since these labels are always followed by a colon in the source text.
const STRUCTURED_ABSTRACT_LABELS =
  /\b(BACKGROUND|AIMS?|OBJECTIVES?|PURPOSE|IMPORTANCE|INTRODUCTION|METHODS?|DESIGN|SETTING|PARTICIPANTS|INTERVENTIONS?|RESULTS|FINDINGS|DISCUSSION|CONCLUSIONS?|LIMITATIONS|MEASURES|OUTCOMES?|PATIENTS|REGISTRATION)\b/g;

// Three/four-letter month abbreviations as they appear in PubMed dates and
// citations (e.g. "Jun 2026", "Sept. 12"). Kokoro's G2P reads unrecognized
// short tokens like "Jun" letter-by-letter or as a mis-stressed nonsense
// word instead of the month name -- confirmed for "JUN" 2026-07-30. May is
// omitted because the abbreviation and full month name are identical.
const MONTH_ABBREVIATIONS: Record<string, string> = {
  Jan: "January", Feb: "February", Mar: "March", Apr: "April",
  Jun: "June", Jul: "July", Aug: "August",
  Sept: "September", Sep: "September",
  Oct: "October", Nov: "November", Dec: "December"
};
const MONTH_ABBREVIATION_PATTERN = new RegExp(
  `\\b(${Object.keys(MONTH_ABBREVIATIONS).join("|")})\\.?\\b`,
  "gi"
);
function expandMonthAbbreviations(text: string): string {
  return text.replace(MONTH_ABBREVIATION_PATTERN, (match) => {
    const key = match.replace(/\./g, "");
    const canonicalKey = Object.keys(MONTH_ABBREVIATIONS).find(
      (candidate) => candidate.toLowerCase() === key.toLowerCase()
    );
    return canonicalKey ? MONTH_ABBREVIATIONS[canonicalKey] : match;
  });
}

// Kokoro's G2P keeps the colon in "8:30" as a punctuation token, so a time is
// read as "eight ... thirty" with an audible pause in the middle (found
// 2026-10-12 on the AHA 2026 preview: "from 8:30 to 9:45"). Spell clock times
// out as number words so they are one continuous phrase.
const CLOCK_ONES = [
  "zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten",
  "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"
];
const CLOCK_TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
function clockNumberWords(value: number) {
  if (value < 20) return CLOCK_ONES[value];
  const tens = Math.floor(value / 10);
  const ones = value % 10;
  return ones ? `${CLOCK_TENS[tens]} ${CLOCK_ONES[ones]}` : CLOCK_TENS[tens];
}
const CLOCK_TIME_RANGE_PATTERN = /(\b\d{1,2}:\d{2}(?:\s*[ap]\.?\s?m\b\.?)?)\s*[-–—]\s*(?=\d{1,2}:\d{2})/gi;
const CLOCK_TIME_PATTERN = /(?<![\d:.])([01]?\d|2[0-3]):([0-5]\d)(?![\d:])(?:\s*([ap])\.?\s?m\b(\.)?)?/gi;
const TIME_ZONE_WORDS = /^\s+(?:Central|Eastern|Pacific|Mountain|Standard|Daylight|ET|CT|PT|MT|EST|EDT|CST|CDT|PST|PDT|MST|MDT|GMT|UTC)\b/;
export function expandClockTimes(text: string): string {
  return text
    .replace(CLOCK_TIME_RANGE_PATTERN, "$1 to ")
    .replace(CLOCK_TIME_PATTERN, (match, hour: string, minute: string, meridiem: string | undefined, dot: string | undefined, offset: number, whole: string) => {
      const minuteValue = Number(minute);
      const minuteWords = minuteValue === 0
        ? (meridiem ? "" : "o clock")
        : minuteValue < 10 ? `oh ${clockNumberWords(minuteValue)}` : clockNumberWords(minuteValue);
      // Misaki reads the bare "AM"/"PM" as the letters "ay em"/"pee em". A
      // spaced "A M" is read as the article "a" ("uh em"), and "o'clock"
      // drops its first syllable, so both are respelled here.
      const spoken = [clockNumberWords(Number(hour)), minuteWords, meridiem ? `${meridiem.toUpperCase()}M` : ""]
        .filter(Boolean)
        .join(" ");
      // "a.m." ends in an abbreviation period. Keep it as a sentence end only
      // when a new sentence clearly starts after it (not before a time zone).
      const rest = whole.slice(offset + match.length);
      const endsSentence = Boolean(dot) && (rest === "" || (/^\s+[A-Z]/.test(rest) && !TIME_ZONE_WORDS.test(rest)));
      return endsSentence ? `${spoken}.` : spoken;
    });
}

// Spoken-only spellings shared by every configured TTS persona. Visible copy,
// titles, citations, and source text retain the companies' official spelling.
// Places that follow a city in "City, Place". Kokoro turns that comma into a
// pause ("Madrid ... Spain"), which sounds unnatural, so the comma is dropped.
const PLACE_AFTER_CITY =
  "Spain|Portugal|France|Germany|Italy|Switzerland|Austria|Belgium|Netherlands|Denmark|Sweden|Norway|Finland|Ireland|England|Scotland|Wales|Greece|Poland|Hungary|Czechia|Turkey|Israel|Canada|Mexico|Brazil|Argentina|Japan|China|Korea|Singapore|India|Australia|United Kingdom|United States|" +
  "Alabama|Alaska|Arizona|Arkansas|California|Colorado|Connecticut|Delaware|Florida|Georgia|Hawaii|Idaho|Illinois|Indiana|Iowa|Kansas|Kentucky|Louisiana|Maine|Maryland|Massachusetts|Michigan|Minnesota|Mississippi|Missouri|Montana|Nebraska|Nevada|New Hampshire|New Jersey|New Mexico|New York|North Carolina|North Dakota|Ohio|Oklahoma|Oregon|Pennsylvania|Rhode Island|South Carolina|South Dakota|Tennessee|Texas|Utah|Vermont|Virginia|Washington|West Virginia|Wisconsin|Wyoming|D\\.C\\.";
const CITY_COMMA_PLACE = new RegExp(`\\b([A-Z][A-Za-z.'-]+(?: [A-Z][A-Za-z.'-]+)*), (${PLACE_AFTER_CITY})(?=[\\s.,;:!?)]|$)`, "g");

export const PHARMA_SPOKEN_PRONUNCIATIONS = [
  ["AbbVie", "Abb-vee"],
  ["Alimentiv", "Ullimentiv"],
  ["Dasl-HiCaP", "Dazzle-Hy-cap"],
  ["Hansoh", "Hahn-soh"],
  ["Keymed", "Kee-med"],
  ["Lu Xie", "Loo Shee-yeh"],
  ["Orion", "Oh-ree-on"],
  ["Rui-Hua Xu", "Ruhwa Shoo"],
  ["Sone-Ve", "Soh-nee Vee"],
  ["HUTCHMED", "Hutch-med"],
  ["KRAS", "Kay-rass"],
  ["Sachi", "Sah-chee"],
  ["Apnimed", "Ap-nih-med"],
  ["Amgen", "Amgen"],
  ["AstraZeneca", "AstraZeneca"],
  ["BioNTech", "Bye-on-tek"],
  ["Boehringer Ingelheim", "Bear-ing-er Ing-el-hime"],
  ["Bristol Myers Squibb", "Bris-tol Myers Squibb"],
  ["Daiichi Sankyo", "Dye-ee-chee Sank-yoh"],
  ["Eli Lilly", "Ee-ly Lilly"],
  // 2026-12-11 (operator): "Jen-en-tek" came out choppy, JEN-ENT-EK with every
  // syllable stressed (ʤˈɛnˈɛntˈɛk). The plain word already reads JEN-un-tek
  // (ʤˈɛnəntˌɛk) in both voices, so normalize case (ALL-CAPS was spelled out)
  // and the common "Genentec" misspelling to it.
  ["Genentech", "Genentech"],
  ["Genentec", "Genentech"],
  ["Gilead", "Gil-ee-ad"],
  ["GlaxoSmithKline", "Glak-so Smith Kline"],
  ["GSK", "G S K"],
  ["Insmed", "Ins-med"],
  ["Merck", "Murk"],
  ["Necchi", "Nekki"],
  ["Novartis", "no-vahr-tiss"],
  ["Novo Nordisk", "No-vo Nor-disk"],
  ["Pfizer", "Fye-zer"],
  ["Regeneron", "Reh-jen-er-on"],
  ["Roche", "Rohsh"],
  ["Sanofi", "Sah-no-fee"],
  ["SynAIRgy", "Synergy"],
  ["Takeda", "Tah-keh-dah"],
  ["Taiho", "Tie-ho"],
  // 2026-11-05 (operator, ASH 2026 Update 1): default G2P read gemcitabine as
  // "JEM-sih-tab-een" and oxaliplatin as "OX-uh-LIP-luh-tin". These give
  // jem-SITE-uh-been and ox-AL-ih-plat-in.
  ["gemcitabine", "jem-site-uh-bean"],
  ["oxaliplatin", "ox-alley-platin"],
  // 2026-11-05 (ASH 2026 Update 2): default G2P read "or-LAH-bru-tinib".
  ["orelabrutinib", "or-ella-brutinib"],
  // 2026-11-06: default G2P read dysesthesia "DYE-sis-THEE-zhuh"; this gives dis-es-THEE-zhuh.
  ["dysesthesia", "diss-ess-theezha"],
  ["dysaesthesia", "diss-ess-theezha"]
] as const;

function applyPharmaSpokenPronunciations(text: string) {
  return PHARMA_SPOKEN_PRONUNCIATIONS.reduce((result, [company, spoken]) => {
    const escaped = company.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&");
    return result.replace(new RegExp(`\\b${escaped}\\b`, "gi"), spoken);
  }, text);
}

// House style: the abbreviation ALL is always read as "acute lymphocytic
// leukemia" (also when the script spells out "acute lymphoblastic leukemia (ALL)").
export function expandAllAbbreviation(script: string) {
  return script
    .replace(/acute lympho(?:blastic|cytic) leuka?emia \(ALL\)/gi, "acute lymphocytic leukemia")
    .replace(/\bALL\b/g, "acute lymphocytic leukemia");
}

export function applySpokenPronunciations(script: string, sourceContext: string | ReadonlyMap<string, string> = script) {
  script = expandAllAbbreviation(cleanNarrationText(script));
  assertCleanNarration(script);
  const definitions = typeof sourceContext === "string" ? extractSpokenAbbreviationDefinitions(sourceContext) : sourceContext;
  return applyPharmaSpokenPronunciations(expandMonthAbbreviations(expandRomanNumerals(expandDefinedAbbreviations(expandClockTimes(script), definitions))))
    // PubMed sometimes exposes a combined "BACKGROUND AND AIMS:" label.
    // Older cards wrapped that raw label inside the normalized Background
    // section, producing "Background: Background and aims:" on air. Keep
    // one viewer-facing section cue and let Kokoro read AIMS as the word.
    .replace(/\bBackground\s*:\s*(?:Background\s+and\s+Aims?|Aims?)\s*:\s*/gi, "Background: ")
    .replace(/\b(Background|Methods?|Results?|Discussion|Conclusions?)\s*:\s*\1\s*:\s*/gi, "$1: ")
    .replace(STRUCTURED_ABSTRACT_LABELS, (word) => word.charAt(0) + word.slice(1).toLowerCase())
    // Keep this endpoint phrase intact even when generated copy inserts
    // punctuation that would otherwise create an unnatural TTS pause.
    .replace(/\bobjective\s*[,;:—–-]?\s*response\s*[,;:—–-]?\s*rate\b/gi, "objective response rate")
    // Avoid the audible "novel novel" duplication sometimes produced for
    // combination regimens (including the hyphenated "novel-novel" form).
    .replace(/\bnovel\s*(?:[-—–,]\s*|\s+)novel\b/gi, "novel")
    // Rule 1: strip URLs — TTS would read out raw links character-by-character
    .replace(/https?:\/\/[^\s)\]}>]+/g, "")
    .replace(/\bwww\.\S+/g, "")
    // Rule 3: strip internal process labels that sneak into scripts
    .replace(/\boperator[- ](?:added|selected)\b[^.!?\n]*/gi, "")
    .replace(/\bsource[- ]only\s+schedule\b[^.!?\n]*(?:[.!?]|\n|$)/gi, "")
    .replace(/\bcheck(?:ing)?\s+using\s+official\s+meeting\s+sources\b[^.!?\n]*(?:[.!?]|\n|$)/gi, "")
    .replace(/\bofficial\s+source\s+desk\s+is\s+monitoring\b[^.!?\n]*(?:[.!?]|\n|$)/gi, "")
    .replace(/\bConference\s*Hype\s+ASCO\s+energy\s*,?\s+all\s+day\b[^.!?\n]*(?:[.!?]|\n|$)/gi, "")
    .replace(/\bmonitored\s+X\s+(?:voice|narrative|voices)\b/gi, "")
    .replace(/\bsource[- ]backed\s+\w+\s+narrative\b/gi, "")
    .replace(/\bapproved\s+for\s+broadcast\b/gi, "")
    .replace(/\baudience\s+tip\b/gi, "")
    // Rule 4: ≈ → "approximately"
    .replace(/≈/g, "approximately")
    // Rule 6: @ and # in social posts — drop @ entirely, keep hashtag word
    .replace(/@\w{1,15}/g, "")
    .replace(/#(\w+)/g, "$1")
    // Punctuation: replace colons (not in time like 9:30) with a pause comma
    .replace(/(?<!\d):(?!\d{2})/g, ",")
    // Em dashes and en dashes → natural pause
    .replace(/\s*[—–]\s*/g, ", ")
    // Bullet points → sentence break
    .replace(/[•·]\s*/g, ". ")
    // Remove brackets and parentheses (often contain meta info like citations)
    // PD-(L)1 includes both receptor and ligand inhibitors; never erase the L.
    .replace(/\bPD-\(L\)1\b/gi, "P D 1 or P D L 1")
    .replace(/\[[^\]]{1,80}\]/g, "")
    .replace(/\([^)]{1,80}\)/g, "")
    // Percent sign → "percent"
    .replace(/(\d)\s*%/g, "$1 percent")
    .replace(/\bASCO\b/g, "Ask-ho")
    .replace(/\bMI\b/g, "M I")
    // Immunoglobulin isotypes (IgA, IgG, IgM, IgE, IgAN) were read as the word
    // "ig" (rhymes with eeg). Spell them as letters; hyphens keep the final A
    // from being read as the article "uh".
    .replace(/\bIg([AGMED])N\b/g, "I-G-$1-N")
    .replace(/\bIg([AGMED])(\d)?\b/g, (_match, isotype: string, digit?: string) => `I-G-${isotype}${digit ? ` ${digit}` : ""}`)
    .replace(/\bIg\b/g, "I-G")
    // "pre" (2026-10-24, checked with Kokoro's G2P): merged words outside the
    // lexicon reduce it to "priss"/"pruh" (prespecified, preclinical), while
    // hyphenated "pre-" words read a clean, lightly stressed "pree". So keep
    // hyphens, re-hyphenate the merged words the lexicon gets wrong, and spell
    // "specified" with "pree" (the hyphenated form put the stress on "pree").
    .replace(/\b([Pp])re-?specified\b/g, "$1reespecified")
    // 2026-11-04 (operator request, ASH 2026 preview): Kokoro read
    // "trispecific" as "TRISS-specific" (tɹˌɪspɪsˈɪfɪk). "try-specific"
    // gives the long "TRY" vowel (tɹˌIspəsˈɪfɪk), matching how it already
    // reads "bispecific". Lowercase respelling: ALL-CAPS gets spelled out.
    .replace(/\b([Tt])ri-?specific(s?)\b/g, "$1ry-specific$2")
    // 2026-11-28 (operator): Kokoro read "myelofibrosis" as
    // "my-ih-LAH-fih-BRO-sis" (mˌIɪlˌɑfɪbɹˈOsɪs). "myalo fibrosis" gives
    // "MY-uh-low fye-BRO-sis" (mˈIəlˌO fIbɹˈOsɪs) in both voices; the
    // hyphenated "myalo-fibrosis" falls back to the short "fih".
    .replace(/\b(?:([Mm])yelofibrosis|MYELOFIBROSIS)\b/g, (_m, m?: string) => `${m ?? "m"}yalo fibrosis`)
    // 2026-11-29 (operator): AL, as in AL amyloidosis, is two letters, "A L",
    // not the word "al". The American voice read bare "AL" as "al" (ˈæl);
    // "A-L" gives "ay-el" (ˈAˌɛl) in both voices. Upper case only.
    .replace(/\bAL\b/g, "A-L")
    // 2026-11-29: Kokoro read OB756 as "ob" and DCISionRT as "D C I sion".
    .replace(/\bOB756\b/g, "O-B 756")
    .replace(/\bDCISionRT\b/g, "decision R-T")
    // Kure Cells / UF-Kure19 is "cure"; Kokoro said "koo-RAY".
    .replace(/\bKure(?=\b|\d)/g, "Cure")
    // 2026-11-29 (operator): daratumumab is "dar-uh-TOOM-yoo-mab"; Kokoro
    // stressed "da-RAH" (dæɹˈɑTumjˌumæb). "darra-toomumab" gives
    // dˈæɹətˈumjumˌæb / dˈaɹətˈuːmjuːmˌab. Teclistamab is "tek-LISS-tuh-mab";
    // Kokoro stressed "TEK" (tˈɛklɪstˌæmæb). "tek-lissta-mab" gives tˈɛklˈɪstəmˈæb.
    .replace(/\b(?:([Dd])aratumumab|DARATUMUMAB)\b/g, (_m, d?: string) => `${d ?? "d"}arra-toomumab`)
    .replace(/\b(?:([Tt])eclistamab|TECLISTAMAB)\b/g, (_m, t?: string) => `${t ?? "t"}ek-lissta-mab`)
    // 2026-12-11 (operator): pemetrexed is "pem-uh-TREX-ed"; Kokoro said
    // "PEM-ee-turkst" (pˈɛmiTəɹkst) and spelled out ALL-CAPS PEMETREXED.
    // "pemma-trexid" gives pˈɛmətɹˈɛksɪd in both voices.
    .replace(/\b(?:([Pp])emetrexed|PEMETREXED)\b/g, (_m, p?: string) => `${p ?? "p"}emma-trexid`)
    // 2026-12-25 (operator): "cardiometabolic" was read "cardio-muh-TAB-OL-ic"
    // (…mətˌæbˈɑlɪk). Plain "metabolic" already reads "met-uh-BOL-ic", so
    // hyphenating the merged words (cardio-, immuno-, neuro-) fixes them:
    // kˌɑɹdiOmˌɛTəbˈɑlɪk. Lowercase, because ALL-CAPS gets spelled out.
    .replace(/\b(cardio|immuno|neuro)-?metabolic/gi, (_m, prefix: string) => `${/^[A-Z][a-z]/.test(prefix) ? prefix : prefix.toLowerCase()}-metabolic`)
    // 2026-11-16 (operator): Lopez is a surname and must be read as the name,
    // "LOH-pez". Title-case Lopez/López already reads that way in both the
    // American and British voices (lˈOpɛz / lˈQpɛz), but ALL-CAPS LOPEZ, as in
    // abstract author lists, was spelled out letter by letter. Normalize every
    // casing and accent to "Lopez" (hyphenated names like Lopez-Garcia keep
    // their second part).
    .replace(/\b(?:L[OÓ]PEZ|L[oó]pez|lopez)\b/g, "Lopez")
    // 2026-11-06 (operator, ACR 2026 Update 5): "Triumph-4 and Triumph-1 knee"
    // was read "Triumph ... one-knee": Kokoro paused inside a name+digit token
    // (Triumph-1 took about 1.0 s against 0.68 s for "Triumph-one") and then ran
    // the digit into the next word. Spelling the number keeps a trial name such
    // as Triumph-1, Lotis-5 or Synchronize-2 together. Only Capitalized names
    // (ALL-CAPS acronyms like GLP-1 or PD-1 are untouched) and 1-99 without a
    // leading zero, so codes like Bipave-001 stay as they are.
    .replace(/\b([A-Z][a-z]+(?:-[A-Z][a-z]+)*)-([1-9]\d?)\b(?![.,]\d)/g, (_match, name: string, num: string) => `${name}-${clockNumberWords(Number(num)).replace(" ", "-")}`)
    .replace(/\b([Pp])re(surgical|clinical|dose|screening|meeting)\b/g, "$1re-$2")
    .replace(CITY_COMMA_PLACE, "$1 $2")
    .replace(/\bESC\b/g, "E S C")
    // The "ch" in cholangiocarcinoma is pronounced as a hard "k" sound,
    // not as "cho". Removing the silent h gives Kokoro the intended
    // "colangio-carcinoma" pronunciation without changing visible card copy.
    .replace(/\bcholangiocarcinoma\b/gi, "colangiocarcinoma")
    .replace(/\bIb\b/g, "one B")
    .replace(/\b1b\b/gi, "one B")
    .replace(/\bECOG\b/g, "EE-kog")
    .replace(/\bpCR\b/g, "pathologic complete response")
    .replace(/\bCR\b/g, "complete response")
    .replace(/\bPR\b/g, "partial response")
    .replace(/\bWHO\b/g, "World Health Organization")
    .replace(/\bNCI\b/g, "N-C-I")
    // Clean up stray commas and double spaces left behind
    .replace(/,\s*,/g, ",")
    .replace(/\s{2,}/g, " ")
    .trim();
}

function runProcess(command: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: "pipe" });
    let stderr = "";
    child.stderr?.on("data", (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    child.on("error", reject);
    child.on("exit", (code) => {
      if (code === 0) {
        resolve();
      } else {
        reject(
          new Error(
            `${path.basename(command)} exited with code ${code}: ${stderr.slice(0, 300)}`
          )
        );
      }
    });
  });
}

export async function synthesizeSpeech({
  script,
  persona
}: {
  script: string;
  persona: Persona;
}) {
  const voiceName = process.env[persona.voiceEnvKey];
  if (!voiceName) {
    return {
      provider: "skipped",
      audioPath: null,
      note: `TTS skipped — set ${persona.voiceEnvKey} to a Kokoro voice ID (e.g. am_fenrir).`
    };
  }

  const processedScript = applySpokenPronunciations(script);

  // HTTP mode — if VOICE_API_URL is set, call a hosted Kokoro FastAPI endpoint
  if (env.VOICE_API_URL) {
    const response = await fetch(`${env.VOICE_API_URL}/v1/audio/speech`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "kokoro",
        input: processedScript,
        voice: voiceName,
        response_format: "mp3"
      })
    });
    if (!response.ok) {
      throw new Error(`Kokoro TTS failed: ${response.status} ${await response.text()}`);
    }
    return {
      provider: "kokoro-http",
      audioBuffer: Buffer.from(await response.arrayBuffer()),
      note: "Audio generated by Kokoro (HTTP)."
    };
  }

  // Local Python mode — spawn scripts/generate-kokoro-dj-voice.py directly.
  // Requires: pip install kokoro numpy soundfile
  // Voice IDs: am_fenrir, af_heart, af_bella, am_michael, bm_lewis, af_sarah, am_echo, am_adam
  const tempId = `kokoro-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const tempWav = path.join(tmpdir(), `${tempId}.wav`);
  const tempMp3 = path.join(tmpdir(), `${tempId}.mp3`);
  const pyScript = path.resolve("scripts/generate-kokoro-dj-voice.py");
  const ffmpeg = process.env.FFMPEG_PATH ?? "ffmpeg";

  // KOKORO_PYTHON_CMD overrides auto-detection.
  // Default: "py -3.12" on Windows, "python3" on Linux/macOS.
  const rawPyCmd = process.env.KOKORO_PYTHON_CMD;
  const [pyCmd, ...pyPrefix] = rawPyCmd
    ? rawPyCmd.split(/\s+/)
    : process.platform === "win32"
      ? ["py", "-3.12"]
      : ["python3"];

  try {
    await runProcess(pyCmd, [
      ...pyPrefix,
      pyScript,
      "--mode",
      "stinger",
      "--voice",
      voiceName,
      "--output",
      tempWav,
      "--text",
      processedScript
    ]);

    // Convert WAV → MP3 with FFmpeg
    await runProcess(ffmpeg, [
      "-y",
      "-i",
      tempWav,
      "-c:a",
      "libmp3lame",
      "-b:a",
      "128k",
      tempMp3
    ]);

    const audioBuffer = await readFile(tempMp3);
    return {
      provider: "kokoro-local",
      audioBuffer,
      note: "Audio generated by local Kokoro Python library."
    };
  } finally {
    await Promise.all([
      rm(tempWav, { force: true }).catch(() => {}),
      rm(tempMp3, { force: true }).catch(() => {})
    ]);
  }
}

// Korean-dub path (conferencehype.com/admin "Dub to Korean" button). Kokoro
// has no Korean voice in its own official voice/language list, so this is a
// second, parallel synthesis path against real OpenAI's TTS API -- not the
// Grok-compatible endpoint LLM_API_KEY/LLM_BASE_URL point at (see LLM_MODEL's
// default in lib/env.ts), which has no public TTS endpoint. Deliberately does
// NOT call applySpokenPronunciations: that function's regexes (Roman
// numerals, ASCO/ECOG/etc spellings, month abbreviations...) are tuned for
// Kokoro's English G2P and would corrupt Korean script.
export async function synthesizeKoreanSpeech({
  script
}: {
  script: string;
}): Promise<
  | { provider: "openai-tts"; audioBuffer: Buffer; note: string }
  | { provider: "skipped"; audioBuffer: null; note: string }
> {
  if (!env.OPENAI_API_KEY) {
    return {
      provider: "skipped",
      audioBuffer: null,
      note: "Korean TTS skipped — set OPENAI_API_KEY (a real OpenAI key, distinct from LLM_API_KEY) to enable it."
    };
  }
  const client = new OpenAI({ apiKey: env.OPENAI_API_KEY });
  const response = await client.audio.speech.create({
    model: "gpt-4o-mini-tts",
    voice: env.OPENAI_TTS_KOREAN_VOICE as unknown as "onyx",
    input: script,
    response_format: "mp3"
  });
  const audioBuffer = Buffer.from(await response.arrayBuffer());
  return {
    provider: "openai-tts",
    audioBuffer,
    note: "Audio generated by OpenAI TTS (Korean)."
  };
}

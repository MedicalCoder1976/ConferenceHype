export type ClinicalEvidencePackagingInput = {
  title?: string;
  specialty?: string;
  sourceText: string;
  studyNames?: string[];
  explicitTopic?: string;
  multiTopic?: boolean;
  // Story / Meeting Watch videos cover many papers; their trial line must be
  // one the title names. Journal shows keep featuring their first study.
  entityMustMatchTitle?: boolean;
};

export type ClinicalEvidencePackaging = {
  clinicalTopic: string;
  specialtyLabel: string;
  primaryEntity?: string;
  outcomeHook: string;
  youtubeTitle: string;
  thumbnailHook: string;
  thumbnailEntity?: string;
};

// Disease acronyms (NSCLC, SCLC, HCC, CKD, T2D) do not count when a hyphen
// glues them into a trial name: "ARMMS-T2D" in an ObesityWeek title made the
// opening slide read "Type 2 Diabetes" (2026-11-14). Spelled-out names still match.
const TOPIC_PATTERNS: Array<[string, RegExp]> = [
  ["Chronic Lymphocytic Leukemia", /\b(?:chronic lymphocytic leukemia|CLL)\b/i],
  ["Acute Myeloid Leukemia", /\b(?:acute myeloid leukemia|AML)\b/i],
  ["Acute Lymphoblastic Leukemia", /\bacute lymphoblastic leukemia\b/i],
  // 2026-11-28: ASH 2026 CML ABSTRACTS Update 21 opened as "ASH 2026" because
  // CML had no label.
  ["Chronic Myeloid Leukemia", /\b(?:chronic myeloid leukemia|CML)\b/i],
  ["Mantle Cell Lymphoma", /\bmantle cell lymphoma\b/i],
  ["Diffuse Large B-Cell Lymphoma", /\b(?:diffuse large B-cell lymphoma|DLBCL)\b/i],
  ["Follicular Lymphoma", /\bfollicular lymphoma\b/i],
  ["Marginal Zone Lymphoma", /\bmarginal zone lymphoma\b/i],
  ["Hodgkin Lymphoma", /\b(?<!non-)Hodgkin(?:'s)? lymphoma\b/i],
  ["Multiple Myeloma", /\bmultiple myeloma\b/i],
  ["Myelodysplastic Syndrome", /\b(?:myelodysplastic syndrome|MDS)\b/i],
  ["Myelofibrosis", /\bmyelofibrosis\b/i],
  ["Breast Cancer", /\b(?:breast cancer|breast carcinoma|HER2-positive breast|triple-negative breast)\b/i],
  ["Lung Cancer", /\b(?:lung cancer|non-small cell lung|small cell lung|(?<!-)NSCLC|(?<!-)SCLC)\b/i],
  ["Prostate Cancer", /\bprostate (?:cancer|carcinoma|tumou?r)\b/i],
  ["Colorectal Cancer", /\b(?:colorectal|colon|rectal) (?:cancer|carcinoma|tumou?r)\b/i],
  ["Pancreatic Cancer", /\bpancrea(?:tic|s) (?:cancer|carcinoma|adenocarcinoma|tumou?r)\b/i],
  ["Gastric Cancer", /\b(?:gastric|stomach|gastroesophageal|gastro-oesophageal) (?:cancer|carcinoma|adenocarcinoma)\b/i],
  ["Liver Cancer", /\b(?:liver cancer|hepatocellular carcinoma|(?<!-)HCC)\b/i],
  ["Kidney Cancer", /\b(?:kidney|renal cell) (?:cancer|carcinoma)\b/i],
  ["Bladder Cancer", /\b(?:bladder cancer|urothelial carcinoma)\b/i],
  ["Ovarian Cancer", /\bovarian (?:cancer|carcinoma)\b/i],
  ["Endometrial Cancer", /\bendometrial (?:cancer|carcinoma)\b/i],
  ["Cervical Cancer", /\bcervical (?:cancer|carcinoma)\b/i],
  ["Melanoma", /\bmelanoma\b/i],
  ["Brain Cancer", /\b(?:glioblastoma|glioma|brain cancer)\b/i],
  ["Head and Neck Cancer", /\bhead and neck (?:cancer|carcinoma)\b/i],
  ["Sarcoma", /\bsarcoma\b/i],
  ["Heart Failure", /\bheart failure\b/i],
  ["Coronary Artery Disease", /\b(?:coronary artery disease|coronary heart disease|myocardial infarction|heart attacks?)\b/i],
  ["Atrial Fibrillation", /\batrial fibrillation\b/i],
  ["Cardiovascular Disease", /\b(?:cardiovascular disease|cardiovascular events?|atherosclerosis)\b/i],
  ["Stroke", /\bstroke\b/i],
  ["Alzheimer Disease", /\bAlzheimer(?:'s)? disease\b/i],
  ["Parkinson Disease", /\bParkinson(?:'s)? disease\b/i],
  ["Multiple Sclerosis", /\bmultiple sclerosis\b/i],
  ["Epilepsy", /\bepilepsy\b/i],
  ["Chronic Kidney Disease", /\b(?:chronic kidney disease|(?<!-)CKD)\b/i],
  ["Type 2 Diabetes", /\b(?:type 2 diabetes|(?<!-)T2D)\b/i],
  ["Obesity", /\bobesity\b/i],
  ["Rheumatoid Arthritis", /\brheumatoid arthritis\b/i],
  ["Inflammatory Bowel Disease", /\b(?:inflammatory bowel disease|Crohn(?:'s)? disease|ulcerative colitis)\b/i],
  ["Major Depression", /\b(?:major depression|major depressive disorder)\b/i],
  ["Schizophrenia", /\bschizophrenia\b/i],
  ["COVID-19", /\b(?:COVID-19|SARS-CoV-2)\b/i],
  ["HIV", /\bHIV\b/i],
  ["Influenza", /\binfluenza\b/i]
];

const GENERIC_TITLE_PREFIXES = [
  /^ConferenceHype\s*:\s*/i,
  /^Physician Education\s*:\s*/i,
  /^Clinical Evidence Brief\s*[:|-]\s*/i,
  /^(?:Journal|Meeting) Watch\s*:\s*/i
];

function clean(value: string) {
  let output = value.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  for (const prefix of GENERIC_TITLE_PREFIXES) output = output.replace(prefix, "").trim();
  return output.replace(/[|-]+$/g, "").trim();
}

function truncateAtWord(value: string, maxLength: number) {
  const normalized = clean(value);
  if (normalized.length <= maxLength) return normalized;
  const sliced = normalized.slice(0, maxLength - 1);
  const boundary = sliced.lastIndexOf(" ");
  return sliced.slice(0, boundary >= Math.floor(maxLength * 0.6) ? boundary : sliced.length).trimEnd() + "...";
}

const SPECIALIST_TITLE_LABELS: Record<string, string> = {
  Cardiology: "Cardiologists",
  Gastroenterology: "Gastroenterologists",
  Oncology: "Oncologists",
  Hematology: "Hematologists",
  Neurology: "Neurologists",
  Psychiatry: "Psychiatrists",
  Nephrology: "Nephrologists",
  Pulmonology: "Pulmonologists",
  Endocrinology: "Endocrinologists",
  Rheumatology: "Rheumatologists",
  Dermatology: "Dermatologists",
  Ophthalmology: "Ophthalmologists",
  Urology: "Urologists",
  Radiology: "Radiologists",
  "Radiology / Radiation Oncology": "Radiation Oncologists and Radiologists",
  Surgery: "Surgeons",
  Pediatrics: "Pediatricians",
  "Pediatric Oncology / Pediatrics": "Pediatric Oncologists and Pediatricians",
  "Obstetrics and Gynecology": "Obstetricians and Gynecologists",
  ObGyn: "Obstetricians and Gynecologists",
  "Internal Medicine": "Internists",
  "Family Medicine": "Family Physicians",
  "Emergency Medicine": "Emergency Physicians",
  Anesthesiology: "Anesthesiologists",
  Orthopedics: "Orthopedic Surgeons",
  Multispecialty: "Physicians and Medical Students"
};

export function addSpecialistAudienceToTitle(title: string, specialty?: string, maxLength = 100) {
  const normalizedSpecialty = clean(specialty ?? "");
  if (!normalizedSpecialty || /^(?:story|medicine|medical journal|clinical research)$/i.test(normalizedSpecialty)) {
    return truncateAtWord(title, maxLength);
  }
  const audience = SPECIALIST_TITLE_LABELS[normalizedSpecialty] ?? `${normalizedSpecialty} Specialists`;
  const suffix = ` | For ${audience}`;
  if (title.toLowerCase().includes(audience.toLowerCase())) return truncateAtWord(title, maxLength);
  return `${truncateAtWord(title, Math.max(24, maxLength - suffix.length))}${suffix}`;
}

export function buildJournalClubYoutubeTitle(title: string, specialty?: string, maxLength = 100) {
  const normalizedSpecialty = clean(specialty ?? "");
  const audience = SPECIALIST_TITLE_LABELS[normalizedSpecialty] ?? (
    normalizedSpecialty && !/^(?:medicine|medical journal|clinical research)$/i.test(normalizedSpecialty)
      ? `${normalizedSpecialty} Specialists`
      : "Physicians and APPs"
  );
  const prefix = `JOURNAL CLUB | ${audience} | `;
  return `${prefix}${truncateAtWord(title, Math.max(24, maxLength - prefix.length))}`;
}

export function buildMultiJournalClubYoutubeTitle(title: string, specialties: string[], maxLength = 100) {
  const specialtyLabel = [...new Set(specialties.map(clean).filter(Boolean))].join(" / ") || "Multispecialty";
  const prefix = `JOURNAL CLUB | ${specialtyLabel} | `;
  return `${prefix}${truncateAtWord(title, Math.max(24, maxLength - prefix.length))}`;
}

export function buildRegionalJournalClubYoutubeTitle(title: string, seriesLabel: string, maxLength = 100) {
  const prefix = `JOURNAL CLUB | ${clean(seriesLabel).toUpperCase()} | `;
  return `${prefix}${truncateAtWord(title, Math.max(24, maxLength - prefix.length))}`;
}

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^$()|[\]\\]/g, "\\$&");
}

function resolveSpecialtyLabel(value?: string) {
  const normalized = clean(value ?? "");
  if (!normalized || /^(?:story|medical journal|medicine|multispecialty)$/i.test(normalized)) return "CLINICAL RESEARCH";
  return normalized.toUpperCase();
}

function fallbackTopic(input: ClinicalEvidencePackagingInput) {
  const explicit = clean(input.explicitTopic ?? "");
  if (explicit && !/^(?:story|medicine|medical research|clinical medicine)$/i.test(explicit)) return truncateAtWord(explicit, 48);
  const specialty = clean(input.specialty ?? "");
  if (/oncology|hematology|cancer/i.test(specialty)) return truncateAtWord(`${specialty || "Cancer"} Research`, 48);
  if (specialty && !/^(?:story|medicine|medical journal|multispecialty)$/i.test(specialty)) return truncateAtWord(specialty + " Research", 48);
  const candidate = clean(input.title ?? "").split(/[|]/)[0]?.trim();
  return truncateAtWord(candidate || "Clinical Research", 48);
}

export function extractClinicalTopic(value: string, fallback = "Clinical Research") {
  const matches = TOPIC_PATTERNS.filter(([, pattern]) => pattern.test(value)).map(([label]) => label);
  // ALL is a collision-prone acronym: case-insensitive matching also catches
  // the ordinary word "all" in unrelated stories. Accept the acronym only
  // when the source actually uses the uppercase medical abbreviation.
  if (/\bALL\b/.test(value)) matches.push("Acute Lymphoblastic Leukemia");
  const unique = [...new Set(matches)];
  if (unique.length === 1) return unique[0];
  if (unique.length > 1) {
    return unique[0];
  }
  return fallback;
}

function resolveOutcomeHook(input: ClinicalEvidencePackagingInput, entity: string | undefined, topic: string) {
  const candidates = [input.title, ...input.sourceText.split(/\n+/).slice(0, 8)]
    .map((value) => clean(value ?? ""))
    .filter(Boolean);
  for (let candidate of candidates) {
    candidate = candidate.replace(/\b(?:NCT|ISRCTN|ACTRN)\s*[-:]?\s*\d{6,}\b\s*[:|-]?\s*/gi, "").trim();
    if (entity) candidate = candidate.replace(new RegExp("^" + escapeRegExp(entity) + "\\s*[:|-]\\s*", "i"), "");
    candidate = candidate.replace(new RegExp("^" + escapeRegExp(topic) + "\\s*[:|-]\\s*", "i"), "");
    candidate = candidate.replace(/^(?:Background|Methods|Results|Discussion|Conclusion)\s*:\s*/i, "");
    if (candidate.length >= 12 && !/^(?:important conferencehype notice|music transition|coverage continues)/i.test(candidate)) {
      return truncateAtWord(candidate, 68);
    }
  }
  return entity ? entity + ": New Evidence Explained" : "New Evidence Explained";
}

function diseasesIn(value: string) {
  return [...new Set(TOPIC_PATTERNS.filter(([, pattern]) => pattern.test(value)).map(([label]) => label))];
}

// 2026-11-28: ASH 2026 GVHD and AL amyloidosis Stories opened as "ASH 2026".
// These labels apply only when a "<Disease> ABSTRACTS" title names them:
// added to TOPIC_PATTERNS they relabeled older videos where the disease was a
// passing mention (ISA 2026 transthyretin videos, ASH Update 5).
const TITLE_ONLY_DISEASES: Array<[string, RegExp]> = [
  ["AL Amyloidosis", /\b(?:AL amyloidosis|light-chain amyloidosis)\b/i],
  ["Graft-Versus-Host Disease", /\b(?:graft-versus-host disease|GVHD)\b/i],
  ["Thalassemia", /\bthalass(?:a)?emia\b/i],
  ["Sickle Cell Disease", /\bsickle cell\b/i],
  ["Hemophilia A", /\bha?emophilia A\b/i],
  ["Hemophilia B", /\bha?emophilia B\b/i],
  // 2026-11-29: "MPN ABSTRACTS" (PV, ET, mastocytosis) opened as "ASH 2026".
  ["Myeloproliferative Neoplasms", /\b(?:MPNs?|myeloproliferative neoplasms?)\b/i],
  ["Paroxysmal Nocturnal Hemoglobinuria", /\b(?:PNH|paroxysmal nocturnal ha?emoglobinuria)\b/i],
  ["Aplastic Anemia", /\baplastic ana?emia\b/i],
  // 2026-12-01: "ITP ABSTRACTS" opened as "ASH 2026".
  ["Immune Thrombocytopenia", /\b(?:ITP|immune thrombocytopenia)\b/i],
  // 2026-12-11: "TTP ABSTRACTS" (Adzynma, Cablivi) opened as "ASH 2026".
  ["Thrombotic Thrombocytopenic Purpura", /\b(?:TTP|thrombotic thrombocytopenic purpura)\b/i]
];

// The disease label on the opening slide / thumbnail (every video type).
// 2026-10-29: the ASCO election Story opened as "BREAKING | Breast Cancer"
// because one candidate's paper was a breast cancer trial and the pattern
// list returned whichever disease it happened to list first. Rule now: one
// disease in the whole text -> that disease. Several -> the disease the
// video's own title names, if it names exactly one; otherwise the video's
// own topic or specialty (fallbackTopic), never an arbitrary first match.
//
// 2026-11-07: the ASCyto26 Exhibit Hall Story opened as "Bladder Cancer"
// because one booth's urine-cytology product got a single passing mention and
// "one disease anywhere -> that disease" took it. For Story and Meeting Watch
// videos (entityMustMatchTitle), a lone disease must also be named in the
// title or topic, or come up at least twice in the text; otherwise the video's
// own topic. Journal shows keep the plain one-disease rule (a single-paper
// segment often names its disease once).
// Distinct sentences that mention the disease. Story/Meeting Watch sourceText
// joins each card's title, summary and script, so one sentence can repeat;
// counting raw matches would let a single passing mention look like two.
function countMentions(pattern: RegExp, value: string) {
  const sentences = value.split(/(?<=[.!?])\s+|\n+/).map((sentence) => clean(sentence)).filter(Boolean);
  return new Set(sentences.filter((sentence) => pattern.test(sentence)).map((sentence) => sentence.toLowerCase())).size;
}

function loneDiseaseIsSubject(input: ClinicalEvidencePackagingInput, label: string) {
  const pattern = TOPIC_PATTERNS.find(([name]) => name === label)?.[1];
  if (!pattern) return true;
  const heading = clean([input.title, input.explicitTopic].filter(Boolean).join(" "));
  if (pattern.test(heading)) return true;
  return countMentions(pattern, input.sourceText ?? "") >= 2;
}

function resolveClinicalTopic(input: ClinicalEvidencePackagingInput, combined: string) {
  const declared = titleAbstractsDisease(input.title ?? "");
  if (declared) return declared;
  const all = diseasesIn(combined);
  if (all.length === 1 && input.entityMustMatchTitle && !loneDiseaseIsSubject(input, all[0])) {
    return fallbackTopic(input);
  }
  if (all.length <= 1) return extractClinicalTopic(combined, fallbackTopic(input));
  const inTitle = diseasesIn(clean(input.title ?? ""));
  if (inTitle.length === 1) return inTitle[0];
  return dominantDisease(input, all) ?? dominantFamily(input, all) ?? fallbackTopic(input);
}

// 2026-11-24: the ASH 2026 Update 10 lymphoma Story (follicular, marginal zone
// and Hodgkin lymphoma, one item each) opened as "ASH 2026": no single subtype
// dominated, and "HIV-negative" added HIV to the mix. When two or more
// subtypes of one family are found and the family as a whole carries the
// script (at least 3 distinct sentences and at least twice any disease outside
// it), the family name is the label.
const DISEASE_FAMILIES: Array<[string, RegExp, string[]]> = [
  ["Lymphoma", /\b(?:lymphoma|DLBCL)\b/i, ["Mantle Cell Lymphoma", "Diffuse Large B-Cell Lymphoma", "Follicular Lymphoma", "Marginal Zone Lymphoma", "Hodgkin Lymphoma"]],
  ["Leukemia", /\b(?:leukemia|CLL|AML|CML)\b/i, ["Chronic Lymphocytic Leukemia", "Acute Myeloid Leukemia", "Acute Lymphoblastic Leukemia", "Chronic Myeloid Leukemia"]]
];

// 2026-11-27: "ASH 2026 Lymphoma ABSTRACTS Update 14: Genmab's Epkinly ..."
// opened as "ASH 2026": the script named only one lymphoma subtype by its
// pattern name (follicular), so the family rule did not fire. A
// "<Disease> ABSTRACTS" title is the operator saying what the video is about,
// so that disease (a single TOPIC_PATTERNS label, or a family name such as
// Lymphoma) is the label. "CLL/MDS" names two diseases and is left to the
// usual rules. ABSTRACTS must be upper case and "ABSTRACTS RELEASED" is not a
// disease title.
function titleAbstractsDisease(title: string) {
  const match = clean(title).match(/^(?:.*?\b20\d{2}\s+)?((?:[A-Z0-9][\w'+/-]*\s+){1,4})ABSTRACTS\b(?!\s+RELEASED)/);
  if (!match) return undefined;
  const phrase = match[1].trim();
  const labels = diseasesIn(phrase);
  if (labels.length === 0) {
    const titleOnly = TITLE_ONLY_DISEASES.filter(([, pattern]) => pattern.test(phrase)).map(([label]) => label);
    if (titleOnly.length === 1) return titleOnly[0];
  }
  if (labels.length === 1) return labels[0];
  if (labels.length > 1) return undefined;
  return DISEASE_FAMILIES.find(([, pattern]) => pattern.test(phrase))?.[0];
}

function dominantFamily(input: ClinicalEvidencePackagingInput, labels: string[]) {
  const text = input.sourceText ?? "";
  for (const [family, familyPattern, members] of DISEASE_FAMILIES) {
    if (labels.filter((label) => members.includes(label)).length < 2) continue;
    const familyCount = countMentions(familyPattern, text);
    const outside = labels
      .filter((label) => !members.includes(label))
      .map((label) => {
        const pattern = TOPIC_PATTERNS.find(([name]) => name === label)?.[1];
        return pattern ? countMentions(pattern, text) : 0;
      });
    const bestOutside = Math.max(0, ...outside);
    if (familyCount >= 3 && familyCount >= bestOutside * 2) return family;
  }
  return undefined;
}

// 2026-11-23: SABCS 2026 ABSTRACTS RELEASED Preview 4 opened as "SABCS 2026"
// instead of "Breast Cancer": the script was about breast cancer throughout,
// but one item mentioned type 2 diabetes and the title (a list of trials)
// named no disease. When one disease clearly carries the script (at least 3
// distinct sentences and at least twice any other disease) it is the label;
// an even spread (the ASCO election Story) still falls back to the topic.
function dominantDisease(input: ClinicalEvidencePackagingInput, labels: string[]) {
  const counts = labels
    .map((label) => {
      const pattern = TOPIC_PATTERNS.find(([name]) => name === label)?.[1];
      return { label, count: pattern ? countMentions(pattern, input.sourceText ?? "") : 0 };
    })
    .sort((a, b) => b.count - a.count);
  const [top, next] = counts;
  if (!top || top.count < 3) return undefined;
  return !next || top.count >= next.count * 2 ? top.label : undefined;
}

// A headline that lists several items ("lidERA Giredestrant, WISDOM Screening,
// GLP-1 Drugs") covers several topics, so no single trial line fits it.
function headlineIsList(title: string) {
  const headline = clean(title).split(":").pop() ?? "";
  return headline.split(/[,;]/).map((part) => part.trim()).filter(Boolean).length >= 2;
}

// Same rule for the trial line under the headline (2026-10-29: the re-rendered
// ASCO election slide showed "DeLLphi-301 trial", the first of many papers the
// script mentioned). When the caller sets entityMustMatchTitle (Story and
// Meeting Watch videos), the trial line shows only the study the title names,
// if exactly one; otherwise no trial line. 2026-11-04: this used to accept a
// lone detected study without checking the title, so the Novo Q3 earnings
// Story opened with "ZEUS trial", a failed heart trial mentioned in passing.
// Journal shows (no flag) keep featuring their first study.
function resolvePrimaryEntity(input: ClinicalEvidencePackagingInput) {
  const names = [...new Set((input.studyNames ?? []).map(clean).filter((name) => Boolean(name) && !/^(?:NCT|ISRCTN|ACTRN)/i.test(name)))];
  if (!input.entityMustMatchTitle || names.length === 0) return names[0];
  // 2026-11-23: Preview 4's title listed three topics but only lidERA was a
  // detected study name, so the slide showed "lidERA trial" under a screening
  // headline. A list headline gets no trial line.
  if (headlineIsList(input.title ?? "")) return undefined;
  const title = clean(input.title ?? "").toLowerCase();
  const named = names.filter((name) => title.includes(name.replace(/\s+trial$/i, "").toLowerCase()));
  return named.length === 1 ? named[0] : undefined;
}

export function buildClinicalEvidencePackaging(input: ClinicalEvidencePackagingInput): ClinicalEvidencePackaging {
  const combined = clean([input.explicitTopic, input.title, input.sourceText].filter(Boolean).join(" "));
  const clinicalTopic = resolveClinicalTopic(input, combined);
  const primaryEntity = resolvePrimaryEntity(input);
  const hook = resolveOutcomeHook(input, primaryEntity, clinicalTopic);
  const entityPrefix = primaryEntity && !hook.toLowerCase().includes(primaryEntity.toLowerCase())
    ? primaryEntity + " - "
    : "";
  const youtubeTitle = truncateAtWord(clinicalTopic + ": " + entityPrefix + hook, 100);
  return {
    clinicalTopic,
    specialtyLabel: resolveSpecialtyLabel(input.specialty),
    primaryEntity,
    outcomeHook: hook,
    youtubeTitle,
    thumbnailHook: truncateAtWord(hook, 58),
    thumbnailEntity: primaryEntity ? truncateAtWord(primaryEntity, 34) : undefined
  };
}

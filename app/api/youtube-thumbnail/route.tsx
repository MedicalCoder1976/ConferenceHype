import { ImageResponse } from "next/og";
import type { NextRequest } from "next/server";

export const runtime = "nodejs";

const WIDTH = 1280;
const HEIGHT = 720;
const COLORS = {
  ink: "#10141f",
  panel: "#1a2233",
  broadcast: "#f4483a",
  cyan: "#35c5d8",
  mint: "#49d39e",
  gold: "#ffbd45",
  paper: "#f8f4eb"
};

function truncate(value: string, maxLength: number) {
  if (value.length <= maxLength) return value;
  return `${value.slice(0, maxLength - 1)}…`;
}

// 2026-12-26: the image renderer only ships a regular-weight font, so
// fontWeight alone never made anything bold. A thin outline in the text's own
// color does.
function bold(color: string, width: number) {
  return { WebkitTextStrokeWidth: width, WebkitTextStrokeColor: color };
}

function viewerLabel(value: string | null) {
  return value?.replace(/\bsource[- ]grounded\b/gi, "").replace(/\s{2,}/g, " ").trim() || undefined;
}

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const tier = params.get("tier") === "dominant" || params.get("tier") === "roundup" ? params.get("tier") : "generic";
  const journal = params.get("journal") ? truncate(params.get("journal")!, 62) : undefined;
  const specialty = params.get("specialty") ? truncate(params.get("specialty")!, 36) : undefined;
  const conference = params.get("conference") ? truncate(params.get("conference")!, 48) : undefined;
  const date = params.get("date") ?? "";
  const eventLine = [params.get("eventLocation"), params.get("eventDates")]
    .filter((value): value is string => Boolean(value?.trim()))
    .map((value) => truncate(value.trim(), 40))
    .join("  |  ")
    .toUpperCase();
  // 2026-12-27 (operator): name the journal on the opening slide when the video
  // covers a published paper, so viewers see a familiar name.
  const journalLine = params.get("journalLine")?.trim() ? truncate(params.get("journalLine")!.trim(), 60).toUpperCase() : undefined;
  const suppliedJournalNames = params.getAll("journalName").map((name) => truncate(name, 58)).filter(Boolean);
  const journalNames = suppliedJournalNames.length ? suppliedJournalNames.slice(0, 2) : journal ? [journal] : [];
  const suppliedJournalCount = Number(params.get("journalCount"));
  const journalCount = Number.isFinite(suppliedJournalCount) && suppliedJournalCount > 0
    ? Math.max(journalNames.length, Math.floor(suppliedJournalCount))
    : journalNames.length;
  const remainingJournalCount = Math.max(0, journalCount - journalNames.length);
  const suppliedPanelLabel = params.get("panelLabel");
  const panelEyebrow = suppliedPanelLabel ? "CONFERENCEHYPE ALERT" : undefined;
  const panelLabel = suppliedPanelLabel
    ? truncate(suppliedPanelLabel.toUpperCase(), 42)
    : journalNames.length > 1
      ? "FEATURED JOURNALS"
      : journalNames.length === 1
        ? "FEATURED JOURNAL"
        : "MEDICAL RESEARCH";
  const suppliedHeadline = viewerLabel(params.get("headline"));
  const seriesLabel = params.get("seriesLabel") ? truncate(params.get("seriesLabel")!, 72) : undefined;
  const journalSeriesName = params.get("journalSeriesName") ? truncate(params.get("journalSeriesName")!, 48) : undefined;
  const isFiveThings = params.get("fiveThings") === "1";
  const isMeetingWatch = params.get("meetingWatch") === "1";
  const topicLabel = params.get("topicLabel") ? truncate(params.get("topicLabel")!, 48) : undefined;
  const entityLabel = params.get("entityLabel") ? truncate(params.get("entityLabel")!, isFiveThings ? 110 : 34) : undefined;
  const detailLabel = params.get("detailLabel") ? truncate(params.get("detailLabel")!, 96) : undefined;
  const promiseLabel = viewerLabel(params.get("promiseLabel")) ? truncate(viewerLabel(params.get("promiseLabel"))!, 48) : undefined;
  const isPersistentFrame = params.get("variant") === "persistent-frame";
  const isCleanStoryLayout = params.get("storyLayout") === "clean";
  const isJournalClub = params.get("journalClub") === "1";
  const articleTitle = viewerLabel(params.get("articleTitle"));
  const headline = suppliedHeadline
    ? isFiveThings ? suppliedHeadline : truncate(suppliedHeadline, 58)
    : tier === "dominant" && journal
      ? journal
      : tier === "roundup" && specialty
        ? `${specialty} Roundup`
        : "ConferenceHype";
  const context = tier === "dominant" ? "Peer-Reviewed Journal Coverage" : tier === "roundup" ? "Medical Journal Coverage" : "Medical Research Broadcast";
  const journalSeriesParts = seriesLabel?.startsWith("JOURNAL CLUB |")
    ? seriesLabel.split("|").map((part) => part.trim()).filter(Boolean)
    : [];
  const persistentSpecialty = isFiveThings
    ? specialty?.toUpperCase()
    : isJournalClub
    ? specialty?.toUpperCase()
    : journalSeriesParts.slice(journalSeriesName ? 2 : 1).join(" • ").toUpperCase() || undefined;

  if (isPersistentFrame) {
    return new ImageResponse(
      (
        <div style={{ width: "100%", height: "100%", display: "flex", position: "relative", color: COLORS.paper, fontFamily: "sans-serif" }}>
          <div style={{ display: "flex", position: "absolute", top: 0, left: 0, width: "100%", height: 82, backgroundColor: "rgba(16,20,31,0.94)", borderTop: `9px solid ${COLORS.broadcast}`, alignItems: "center", padding: "9px 34px 0" }}>
            <div style={{ display: "flex", backgroundColor: COLORS.broadcast, borderRadius: 6, padding: "7px 12px", fontSize: persistentSpecialty ? 23 : 20, fontWeight: 950, letterSpacing: 1 }}>{persistentSpecialty ?? "CONFERENCEHYPE"}</div>
            <div style={{ display: "flex", marginLeft: 20, fontSize: 23, fontWeight: 850, letterSpacing: 0.4 }}>{isFiveThings ? "5 THINGS TO KNOW" : persistentSpecialty ? "JOURNAL CLUB" : seriesLabel ?? panelLabel}</div>
            <div style={{ display: "flex", marginLeft: "auto", color: COLORS.gold, fontSize: 20, fontWeight: 800 }}>{isMeetingWatch ? detailLabel ?? seriesLabel : date}</div>
          </div>
          <div style={{ display: "flex", position: "absolute", bottom: 0, left: 0, width: "100%", height: 72, backgroundColor: "rgba(16,20,31,0.94)", borderBottom: `9px solid ${COLORS.mint}`, alignItems: "center", padding: "0 34px 9px" }}>
            <div style={{ display: "flex", color: COLORS.mint, fontSize: 19, fontWeight: 850, letterSpacing: 0.9 }}>{isMeetingWatch ? seriesLabel : promiseLabel ?? "MEDICAL EVIDENCE, CLEARLY EXPLAINED"}</div>
            <div style={{ display: "flex", marginLeft: "auto", color: "#aeb8ca", fontSize: 17, fontWeight: 700 }}>conferencehype.com</div>
          </div>
        </div>
      ),
      { width: WIDTH, height: HEIGHT }
    );
  }

  if (isMeetingWatch && seriesLabel) {
    const alert = suppliedPanelLabel?.toUpperCase() || "SPECIALIST ALERT";
    return new ImageResponse(
      (
        <div style={{ width: "100%", height: "100%", display: "flex", position: "relative", flexDirection: "column", backgroundColor: COLORS.ink, color: COLORS.paper, fontFamily: "sans-serif", padding: "58px 74px 54px" }}>
          <div style={{ display: "flex", position: "absolute", top: 0, left: 0, width: "100%", height: 18, backgroundColor: COLORS.broadcast }} />
          <div style={{ display: "flex", alignItems: "center", gap: 22 }}>
            <div style={{ display: "flex", backgroundColor: COLORS.broadcast, borderRadius: 9, padding: "12px 20px 10px", fontSize: seriesLabel.length > 34 ? 33 : 43, fontWeight: 950, lineHeight: 1, letterSpacing: 1.3 }}>{seriesLabel.toUpperCase()}</div>
          </div>
          <div style={{ display: "flex", marginTop: 34, color: COLORS.gold, fontSize: alert.length > 34 ? 48 : 62, fontWeight: 950, lineHeight: 0.98 }}>{alert}</div>
          <div style={{ display: "flex", marginTop: 28, color: COLORS.paper, fontSize: headline.length > 52 ? 46 : 58, fontWeight: 900, lineHeight: 1.04, maxWidth: 1120 }}>{headline}</div>
          {entityLabel ? <div style={{ display: "flex", marginTop: 22, color: COLORS.cyan, fontSize: 29, fontWeight: 850, lineHeight: 1.05, maxWidth: 1080 }}>{entityLabel}</div> : null}
          {detailLabel ? <div style={{ display: "flex", marginTop: 18, color: "#aeb8ca", fontSize: 24, fontWeight: 800 }}>{detailLabel}</div> : null}
          <div style={{ display: "flex", marginTop: "auto", color: COLORS.mint, fontSize: 24, fontWeight: 900 }}>{seriesLabel.toUpperCase()}</div>
          <div style={{ display: "flex", position: "absolute", bottom: 0, left: 0, width: "100%", height: 18, backgroundColor: COLORS.mint }} />
        </div>
      ),
      { width: WIDTH, height: HEIGHT }
    );
  }

  if (isFiveThings && specialty) {
    const specialtyFontSize = specialty.length > 28 ? 46 : specialty.length > 20 ? 56 : 66;
    return new ImageResponse(
      (
        <div style={{ width: "100%", height: "100%", display: "flex", position: "relative", flexDirection: "column", backgroundColor: COLORS.ink, color: COLORS.paper, fontFamily: "sans-serif", padding: "64px 76px 58px" }}>
          <div style={{ display: "flex", position: "absolute", top: 0, left: 0, width: "100%", height: 18, backgroundColor: COLORS.broadcast }} />
          <div style={{ display: "flex", alignItems: "center", gap: 22 }}>
            <div style={{ display: "flex", backgroundImage: "linear-gradient(135deg, #ffbd45 0%, #ffe58a 100%)", color: COLORS.ink, border: `4px solid ${COLORS.paper}`, borderRadius: 12, padding: "17px 28px 15px", fontSize: specialtyFontSize, fontWeight: 950, lineHeight: 0.95, letterSpacing: 2.4, boxShadow: "0 0 0 6px rgba(244,72,58,0.78)" }}>{specialty.toUpperCase()}</div>
            {conference ? <div style={{ display: "flex", color: COLORS.paper, fontSize: 34, fontWeight: 900, letterSpacing: 0.8, ...bold(COLORS.paper, 1.6) }}>{conference.toUpperCase()}</div> : null}
          </div>
          {eventLine ? <div style={{ display: "flex", marginTop: 20, color: COLORS.mint, fontSize: 34, lineHeight: 1.05, ...bold(COLORS.mint, 1.6) }}>{eventLine}</div> : null}
          <div style={{ display: "flex", marginTop: 32, color: COLORS.gold, fontSize: headline.length > 80 ? 48 : headline.length > 60 ? 56 : 66, fontWeight: 950, lineHeight: 1.05, maxWidth: 1128, overflowWrap: "break-word" }}>{suppliedHeadline ? headline : `${specialty.toUpperCase()}: 5 Things to Know Today`}</div>
          {entityLabel ? <div style={{ display: "flex", marginTop: 34, color: COLORS.paper, fontSize: entityLabel.length > 30 ? 35 : 42, fontWeight: 850, lineHeight: 1.1, maxWidth: 1060 }}>{entityLabel}</div> : null}
          <div style={{ display: "flex", marginTop: "auto", color: COLORS.cyan, fontSize: 25, fontWeight: 850 }}>DAILY SPECIALTY BRIEFING</div>
          {date ? <div style={{ display: "flex", position: "absolute", right: 76, bottom: 58, color: "#aeb8ca", fontSize: 23, fontWeight: 700 }}>{date}</div> : null}
          <div style={{ display: "flex", position: "absolute", bottom: 0, left: 0, width: "100%", height: 18, backgroundColor: COLORS.mint }} />
        </div>
      ),
      { width: WIDTH, height: HEIGHT }
    );
  }

  if (isJournalClub && journal && specialty && articleTitle) {
    const articleFontSize = articleTitle.length > 170 ? 37 : articleTitle.length > 120 ? 43 : articleTitle.length > 78 ? 50 : 58;
    return new ImageResponse(
      (
        <div style={{ width: "100%", height: "100%", display: "flex", position: "relative", flexDirection: "column", backgroundColor: COLORS.ink, color: COLORS.paper, fontFamily: "sans-serif", padding: "66px 76px 58px" }}>
          <div style={{ display: "flex", position: "absolute", top: 0, left: 0, width: "100%", height: 18, backgroundColor: COLORS.broadcast }} />
          <div style={{ display: "flex", alignItems: "center", gap: 24 }}>
            <div style={{ display: "flex", backgroundColor: COLORS.broadcast, color: COLORS.paper, borderRadius: 10, padding: "13px 22px 11px", fontSize: specialty.length > 28 ? 38 : 48, fontWeight: 950, lineHeight: 0.95, letterSpacing: 2.2, boxShadow: "0 0 0 4px rgba(255,189,69,0.24)" }}>{specialty.toUpperCase()}</div>
            <div style={{ display: "flex", color: COLORS.gold, fontSize: 34, fontWeight: 950, lineHeight: 1.02, maxWidth: 560 }}>JOURNAL CLUB</div>
          </div>
          <div style={{ display: "flex", marginTop: 45, alignItems: "baseline", width: "100%" }}>
            <div style={{ display: "flex", color: COLORS.paper, fontSize: journal.length > 48 ? 35 : 42, fontWeight: 950, lineHeight: 1.05, maxWidth: 900 }}>{journal}</div>
            <div style={{ display: "flex", marginLeft: 20, color: COLORS.gold, fontSize: 27, fontWeight: 850, whiteSpace: "nowrap" }}>{date}</div>
          </div>
          <div style={{ display: "flex", marginTop: 31, width: "100%", height: 3, backgroundColor: COLORS.broadcast }} />
          <div style={{ display: "flex", marginTop: 30, color: COLORS.gold, fontSize: articleFontSize, fontWeight: 900, lineHeight: 1.08, width: "100%", overflowWrap: "anywhere" }}>{articleTitle}</div>
          <div style={{ display: "flex", position: "absolute", bottom: 0, left: 0, width: "100%", height: 18, backgroundColor: COLORS.mint }} />
        </div>
      ),
      { width: WIDTH, height: HEIGHT }
    );
  }

  if (seriesLabel?.startsWith("JOURNAL CLUB |")) {
    const seriesParts = seriesLabel.split("|").map((part) => part.trim()).filter(Boolean);
    const specialtyLine = seriesParts.slice(journalSeriesName ? 2 : 1).join(" • ");
    return new ImageResponse(
      (
        <div style={{ width: "100%", height: "100%", display: "flex", position: "relative", flexDirection: "column", backgroundColor: COLORS.ink, color: COLORS.paper, fontFamily: "sans-serif", padding: "62px 72px 54px" }}>
          <div style={{ display: "flex", position: "absolute", top: 0, left: 0, width: "100%", height: 18, backgroundColor: COLORS.broadcast }} />
          <div style={{ display: "flex", alignItems: "center", gap: 22 }}>
            <div style={{ display: "flex", backgroundColor: COLORS.broadcast, color: COLORS.paper, borderRadius: 10, padding: "13px 22px 11px", fontSize: specialtyLine.length > 42 ? 30 : specialtyLine.length > 28 ? 36 : 46, fontWeight: 950, lineHeight: 0.95, letterSpacing: 1.6 }}>{specialtyLine.toUpperCase()}</div>
            <div style={{ display: "flex", color: COLORS.gold, fontSize: 34, fontWeight: 950, lineHeight: 1.02 }}>JOURNAL CLUB</div>
          </div>
          {journalSeriesName ? <div style={{ display: "flex", marginTop: 25, color: COLORS.paper, fontSize: 25, fontWeight: 850, lineHeight: 1.08 }}>{journalSeriesName}</div> : null}
          <div style={{ display: "flex", marginTop: 34, color: COLORS.gold, fontSize: headline.length > 42 ? 52 : 62, fontWeight: 950, lineHeight: 1.02, maxWidth: 900 }}>{headline}</div>
          <div style={{ display: "flex", marginTop: 34, gap: 22, alignItems: "center" }}>
            {journalNames.map((name) => <div key={name} style={{ display: "flex", color: COLORS.paper, backgroundColor: COLORS.panel, borderRadius: 8, padding: "14px 18px", fontSize: name.length > 32 ? 21 : 25, fontWeight: 850 }}>{name}</div>)}
            {remainingJournalCount > 0 ? <div style={{ display: "flex", color: COLORS.cyan, fontSize: 22, fontWeight: 850 }}>+ {remainingJournalCount} JOURNALS</div> : null}
          </div>
          <div style={{ display: "flex", position: "absolute", bottom: 0, left: 0, width: "100%", height: 18, backgroundColor: COLORS.mint }} />
        </div>
      ),
      { width: WIDTH, height: HEIGHT }
    );
  }

  // 2026-11-29 (operator): the conference name right of the ConferenceHype
  // badge is set at the headline's font size, shrinking only when a long name
  // would not fit beside the badge (about 0.62em per bold capital).
  const headlineFontSize = headline.length > 42 ? 64 : 78;
  const conferenceRoom = (isCleanStoryLayout ? 1128 : 820) - 290;
  const conferenceFontSize = conference ? Math.min(headlineFontSize, Math.floor(conferenceRoom / (0.62 * conference.length))) : headlineFontSize;

  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", backgroundColor: COLORS.ink, color: COLORS.paper, fontFamily: "sans-serif" }}>
        <div style={{ display: "flex", position: "absolute", top: 0, left: 0, width: "100%", height: 18, backgroundColor: COLORS.broadcast }} />
        <div style={{ display: "flex", flexDirection: "column", width: isCleanStoryLayout ? "100%" : "72%", padding: isCleanStoryLayout ? "64px 76px 58px" : "64px 42px 58px 76px", justifyContent: "center" }}>
          <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", marginBottom: seriesLabel ? 14 : 25 }}>
            <div style={{ display: "flex", backgroundColor: COLORS.broadcast, borderRadius: 8, padding: "9px 17px", fontSize: 25, fontWeight: 800, letterSpacing: 1.5 }}>CONFERENCEHYPE</div>
            {conference ? <div style={{ display: "flex", marginLeft: 18, color: COLORS.paper, fontSize: conferenceFontSize, fontWeight: 950, lineHeight: 0.98, letterSpacing: 0.6, ...bold(COLORS.paper, 3) }}>{conference.toUpperCase()}</div> : null}
            {specialty ? <div style={{ display: "flex", marginLeft: 15, color: COLORS.cyan, fontSize: 26, fontWeight: 700 }}>{specialty}</div> : null}
          </div>
          {eventLine ? <div style={{ display: "flex", marginTop: 6, marginBottom: 22, color: COLORS.mint, fontSize: Math.min(44, Math.floor(1120 / (0.66 * eventLine.length))), lineHeight: 1.05, ...bold(COLORS.mint, 2) }}>{eventLine}</div> : null}
          {seriesLabel && !/year-end review/i.test(conference ?? "") ? <div style={{ display: "flex", marginBottom: 12, color: COLORS.paper, fontSize: 27, fontWeight: 900, lineHeight: 1.05, letterSpacing: 1.1, maxWidth: 820 }}>{seriesLabel}</div> : null}
          {topicLabel && !/year-end review/i.test(conference ?? "") && topicLabel.toLowerCase() !== conference?.toLowerCase() ? <div style={{ display: "flex", marginBottom: 15, color: COLORS.cyan, fontSize: 44, fontWeight: 950, lineHeight: 1.02, maxWidth: 820 }}>{topicLabel.toUpperCase()}</div> : null}
          {journalLine ? <div style={{ display: "flex", marginTop: 4, marginBottom: 20 }}><div style={{ display: "flex", backgroundColor: COLORS.paper, borderRadius: 8, padding: "10px 20px", color: COLORS.ink, fontSize: Math.min(40, Math.floor((isCleanStoryLayout ? 1080 : 780) / (0.68 * journalLine.length))), lineHeight: 1.1, ...bold(COLORS.ink, 1.8) }}>{journalLine}</div></div> : null}
          <div style={{ display: "flex", color: COLORS.gold, fontSize: headlineFontSize, fontWeight: 950, lineHeight: 0.98, maxWidth: isCleanStoryLayout ? 1120 : 840, ...bold(COLORS.gold, 2.6) }}>{headline}</div>
          {entityLabel ? <div style={{ display: "flex", marginTop: 20, color: COLORS.mint, fontSize: 36, fontWeight: 900, lineHeight: 1.05, maxWidth: 820 }}>{entityLabel}</div> : null}
          {!topicLabel && detailLabel ? <div style={{ display: "flex", marginTop: 22, color: COLORS.cyan, fontSize: 40, fontWeight: 900, lineHeight: 1.08, maxWidth: 820 }}>{detailLabel}</div> : !topicLabel && context ? <div style={{ display: "flex", marginTop: 18, color: COLORS.cyan, fontSize: 30, fontWeight: 750 }}>{context}</div> : null}
          {date ? <div style={{ display: "flex", marginTop: 18, color: "#aeb8ca", fontSize: 24, fontWeight: 500 }}>{eventLine ? `Video published ${date}` : date}</div> : null}
        </div>
        {!isCleanStoryLayout ? <div style={{ display: "flex", width: "28%", backgroundColor: COLORS.panel, padding: "52px 34px 48px", flexDirection: "column", alignItems: "center", justifyContent: "center", textAlign: "center" }}>
          <div style={{ display: "flex", borderRadius: 8, backgroundColor: COLORS.broadcast, color: COLORS.paper, padding: "12px 18px", alignItems: "center", justifyContent: "center", fontSize: 23, fontWeight: 950, letterSpacing: 1.2 }}>NEW EVIDENCE</div>
          {promiseLabel ? <div style={{ display: "flex", marginTop: 18, color: COLORS.paper, fontSize: 22, fontWeight: 900, lineHeight: 1.08 }}>{promiseLabel}</div> : null}
          <div style={{ display: "flex", marginTop: promiseLabel ? 18 : 28, color: COLORS.gold, fontSize: 18, fontWeight: 800, letterSpacing: 1.6 }}>{panelEyebrow ?? panelLabel}</div>
          {journalNames.length ? (
            <div style={{ display: "flex", flexDirection: "column", width: "100%", marginTop: 20, gap: 18, alignItems: "center" }}>
              {journalNames.map((name) => (
                <div key={name} style={{ display: "flex", color: COLORS.paper, fontSize: name.length > 34 ? 25 : 29, fontWeight: 850, lineHeight: 1.08, justifyContent: "center" }}>{name}</div>
              ))}
              {remainingJournalCount > 0 ? <div style={{ display: "flex", color: COLORS.cyan, fontSize: 22, fontWeight: 800 }}>+ {remainingJournalCount} JOURNALS</div> : null}
            </div>
          ) : (
            <div style={{ display: "flex", marginTop: 24, color: COLORS.paper, fontSize: suppliedPanelLabel ? 30 : 25, fontWeight: 850, lineHeight: 1.1 }}>{panelLabel}</div>
          )}
          <div style={{ display: "flex", marginTop: 28, color: COLORS.mint, fontSize: 17, fontWeight: 750, letterSpacing: 1.3 }}>WHY THIS RESULT MATTERS</div>
        </div> : null}
        <div style={{ display: "flex", position: "absolute", bottom: 0, left: 0, width: "100%", height: 18, backgroundColor: COLORS.mint }} />
      </div>
    ),
    { width: WIDTH, height: HEIGHT }
  );
}

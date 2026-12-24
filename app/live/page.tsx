import type { Metadata } from "next";
import { PublicPlayer } from "@/components/PublicPlayer";
import { SiteFooter, SiteHeader } from "@/components/SiteChrome";
import { StationBoundaryRefresh } from "@/components/StationBoundaryRefresh";
import { getPublicBroadcastContext } from "@/lib/data";
import { pageMetadata } from "@/lib/seo/site";
import { probeChannelNow } from "@/lib/youtube/channelNow";
import { monitoredSocialTags } from "@/lib/sources/registry";

export const dynamic = "force-dynamic";

export const metadata: Metadata = pageMetadata({
  title: "Live Medical Conference Coverage and Commentary",
  description:
    "Watch what ConferenceHype is showing now: live medical conference commentary when a broadcast is on air, or the newest video update when it is not.",
  path: "/live"
});

export default async function LivePage() {
  const [broadcast, probe] = await Promise.all([getPublicBroadcastContext(), probeChannelNow()]);
  const channelNow = probe.result;
  // The old hourly station only wins while it is genuinely on air. Otherwise
  // show what the channel is streaming now (marathons run from GitHub Actions
  // and never write stream_state), else its newest upload. Never a stale id.
  const stationLive = broadcast.streamState.youtubeStatus === "live";
  const useChannel = !stationLive && channelNow !== null;
  const streamState = useChannel
    ? {
        ...broadcast.streamState,
        youtubeVideoId: channelNow.videoId,
        youtubeUrl: `https://www.youtube.com/watch?v=${channelNow.videoId}`,
        youtubeStatus: channelNow.live ? ("live" as const) : ("completed" as const)
      }
    : broadcast.streamState;

  return (
    <main className="min-h-screen">
      <SiteHeader active="live" />
      <StationBoundaryRefresh enabled={broadcast.streamState.continuousEnabled === true} />
      <section className="hype-grid border-b border-ink/10 px-4 py-4 sm:px-5 md:px-8 md:py-8 xl:py-10">
        <div className="mx-auto grid max-w-[1500px] gap-6 md:gap-8 xl:grid-cols-[minmax(560px,0.95fr)_minmax(520px,1.05fr)] xl:items-center">
          <div className="order-2 min-w-0 xl:order-1">
            <div className="mb-4 flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-broadcast px-3 py-1 text-xs font-bold uppercase tracking-wide text-white">
                ConferenceHype live
              </span>
              <span className="rounded-full border border-ink/15 bg-white/70 px-3 py-1 text-xs font-bold uppercase tracking-wide text-ink">
                Source-attributed programming
              </span>
            </div>
            <h1 className="max-w-full text-4xl font-black leading-[0.95] text-ink sm:text-5xl xl:text-6xl">
              Live medical conference coverage
            </h1>
            <p className="mt-4 max-w-2xl text-base font-semibold leading-7 text-ink/78 lg:text-lg lg:leading-8">
              Interactive conference/journal commentary when you cannot attend
              or read, and a live companion when you can. Suggest coverage with{" "}
              <strong>{monitoredSocialTags.primaryHashtag}</strong> or tag{" "}
              <strong>{monitoredSocialTags.botHandle}</strong>.
            </p>
            <div className="mt-5 flex flex-col gap-3 sm:flex-row lg:max-w-xl">
              <a
                href="#player"
                className="inline-flex min-h-12 items-center justify-center bg-ink px-5 py-3 text-sm font-black uppercase text-white"
              >
                Listen now
              </a>
              <a
                href={`https://x.com/intent/tweet?text=${encodeURIComponent(
                  `Suggesting a topic for ConferenceHype ${monitoredSocialTags.primaryHashtag}`
                )}`}
                className="inline-flex min-h-12 items-center justify-center border border-ink bg-white/80 px-5 py-3 text-sm font-black uppercase text-ink"
              >
                Suggest on X
              </a>
            </div>
          </div>
          <div id="player" data-channel-now={probe.note} className="order-1 scroll-mt-3 xl:order-2 xl:sticky xl:top-6">
            <PublicPlayer
              streamState={streamState}
              currentCard={useChannel ? undefined : broadcast.currentCard}
              videoTitle={useChannel ? channelNow.title : undefined}
            />
          </div>
        </div>
      </section>

      {!useChannel && broadcast.cards.length > 0 ? (
        <section className="border-b border-ink/10 bg-white px-4 py-7 sm:px-5 md:px-8">
        <div className="mx-auto max-w-7xl">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <div className="text-xs font-black uppercase tracking-wide text-broadcast">
                Latest completed program
              </div>
              <h2 className="mt-1 text-2xl font-black text-ink">
                Latest broadcast
              </h2>
            </div>
            <span className="border border-ink/10 bg-paper px-3 py-2 text-xs font-black uppercase text-ink/60">
              {broadcast.cards.length} cards
            </span>
          </div>
          <div className="mt-5 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {broadcast.cards.slice(0, 12).map((card) => (
              <article
                key={card.id}
                className="grid gap-2 border border-ink/10 bg-paper/50 p-4"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="bg-ink px-2 py-1 text-[11px] font-black uppercase text-white">
                    {String(card.position).padStart(2, "0")}
                  </span>
                  {card.personaName ? (
                    <span className="text-[11px] font-black uppercase text-ink/50">
                      {card.personaName}
                    </span>
                  ) : null}
                </div>
                <h3 className="text-sm font-black leading-5 text-ink">{card.title}</h3>
                <p className="text-xs font-semibold leading-5 text-ink/65">
                  {card.summary}
                </p>
                {card.sourceUrl ? (
                  <a
                    href={card.sourceUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="text-xs font-black uppercase text-broadcast"
                  >
                    {card.sourceLabel ?? "Source"}
                  </a>
                ) : null}
              </article>
            ))}
          </div>
        </div>
        </section>
      ) : null}

      <SiteFooter />
    </main>
  );
}

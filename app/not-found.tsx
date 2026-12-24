import type { Metadata } from "next";
import Link from "next/link";
import { SiteFooter, SiteHeader } from "@/components/SiteChrome";

export const metadata: Metadata = { title: "Page not found", description: "This ConferenceHype page does not exist." };

export default function NotFound() {
  return (
    <main className="min-h-screen">
      <SiteHeader />
      <section className="hype-grid px-4 py-16 sm:px-5 md:px-8">
        <div className="mx-auto max-w-3xl">
          <h1 className="text-3xl font-black text-ink md:text-5xl">Page not found</h1>
          <p className="mt-3 text-base font-semibold leading-7 text-ink/75">
            This page does not exist or has moved. Try the list of conferences or the newest videos.
          </p>
          <div className="mt-5 flex flex-wrap gap-2">
            <Link href="/" className="inline-flex min-h-11 items-center bg-ink px-4 py-2 text-sm font-black uppercase text-white">
              All conferences
            </Link>
            <Link href="/videos" className="inline-flex min-h-11 items-center border border-ink px-4 py-2 text-sm font-black uppercase text-ink">
              Newest videos
            </Link>
          </div>
        </div>
      </section>
      <SiteFooter />
    </main>
  );
}

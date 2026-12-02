"use client";

import { Analytics, type BeforeSendEvent } from "@vercel/analytics/next";
import { isAdminPath } from "@/lib/analytics";

/**
 * Vercel Web Analytics (added 2026-12-02, to see which pages are hit and when
 * — the Hobby plan's limits are the reason). Cookieless, first-party: the
 * script and its beacons are /_vercel/insights/*, so the CSP's 'self' covers
 * them and the consent banner has nothing to gate.
 *
 * Client component only because `beforeSend` is a function, which the root
 * layout (a server component) can't pass down.
 */
export function beforeSend(event: BeforeSendEvent): BeforeSendEvent | null {
  const url = new URL(event.url);
  // Nothing tracks /admin (see isAdminPath): page views of the panel would
  // swamp the real traffic, since every editing click is one.
  if (isAdminPath(url.pathname)) return null;
  // Keep utm_* (the dashboard has panels for them) and drop the rest: ad click
  // ids (gclid, fbclid, …) are per-person and would split one page into
  // thousands of rows.
  for (const key of [...url.searchParams.keys()]) {
    if (!key.startsWith("utm_")) url.searchParams.delete(key);
  }
  return { ...event, url: url.toString() };
}

export default function VercelAnalytics() {
  return <Analytics beforeSend={beforeSend} />;
}

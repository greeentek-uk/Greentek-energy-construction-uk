import NextLink from "next/link";
import type { ComponentProps } from "react";

/**
 * next/link for the panel, with prefetching off.
 *
 * Every admin page is rendered on demand (nothing in /admin is cached), and
 * next/link prefetches each link as it scrolls into view. So every page load
 * in the panel also rendered the ~10 pages in the sidebar, plus every row of a
 * list like Services or Blog, in the background. On 2026-12-02 that was ~240
 * of the 262 admin renders in an hour of editing, and the biggest share of the
 * Vercel Hobby plan's Active CPU. One or two people use the panel; a click
 * that takes a few hundred ms longer is the right trade.
 *
 * Use this, not next/link, anywhere under src/app/admin. An explicit
 * `prefetch` prop still wins.
 */
export default function AdminLink({ prefetch = false, ...props }: ComponentProps<typeof NextLink>) {
  return <NextLink prefetch={prefetch} {...props} />;
}

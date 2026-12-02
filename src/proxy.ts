import { NextRequest, NextResponse } from "next/server";
import { verifySessionToken, SESSION_COOKIE_NAME } from "@/lib/auth";
import { getAllowedScriptDomainsCached } from "@/lib/db/headScripts";
import { getRedirectsCached, matchRedirect, recordRedirectHit } from "@/lib/db/redirects";
import { buildCsp } from "@/lib/csp";

// Proxy always runs on the Node.js runtime, so Node's crypto module and the
// Mongo driver are both safe to use here.
//
// Every match is a Vercel Function invocation, so the public matcher skips
// what needs neither a CSP nor a redirect (2026-12-02, Hobby plan limits):
// - /api: JSON endpoints, and none relies on the proxy (they check their own
//   secrets). /api/track fires on every page view, so it was two invocations.
// - robots.txt, sitemap.xml, llms.txt: plain files that bots fetch all day.
// - /_vercel: Vercel Web Analytics' script and its beacon on every page view.
// - link prefetches: a CSP only applies to documents, never to the RSC data a
//   prefetch returns. Next's documented pattern. The one cost: a prefetch of a
//   path with a redirect rule isn't redirected, so a link *on this site*
//   pointing at a redirected path shows its 404 on click. Rules are for old
//   external URLs; fix the link rather than relying on the redirect.
export const config = {
  matcher: [
    // The panel is matched on its own, with no `missing` exceptions: anyone
    // can send a prefetch header, and that must never skip the login check.
    "/admin",
    "/admin/:path*",
    {
      source:
        "/((?!api/|_vercel/|_next/static|_next/image|favicon.ico|images/|animations/|robots.txt|sitemap.xml|llms.txt).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};

export async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;

  if (pathname.startsWith("/admin")) {
    if (pathname !== "/admin/login") {
      const token = request.cookies.get(SESSION_COOKIE_NAME)?.value;
      if (!verifySessionToken(token)) {
        const loginUrl = new URL("/admin/login", request.url);
        loginUrl.searchParams.set("next", pathname);
        return NextResponse.redirect(loginUrl);
      }
    }
  } else {
    // Admin routes are skipped so a redirect rule can never lock the panel out.
    const match = matchRedirect(pathname, await getRedirectsCached());
    if (match) {
      if (match.rule.status === 410) {
        return new NextResponse("Gone", { status: 410 });
      }

      const destination = match.destination.startsWith("http")
        ? new URL(match.destination)
        : new URL(`${match.destination}${search}`, request.url);

      // Counted but not awaited — the visitor shouldn't wait on a stats write.
      void recordRedirectHit(match.rule.id);

      return NextResponse.redirect(destination, match.rule.status);
    }
  }

  const response = NextResponse.next();

  // Built per request from the admin's allowlist (cached for a minute) so a tag
  // added in the panel actually runs, instead of being silently blocked by a
  // policy frozen at build time.
  const allowedDomains = await getAllowedScriptDomainsCached();
  response.headers.set("Content-Security-Policy", buildCsp(allowedDomains));

  return response;
}

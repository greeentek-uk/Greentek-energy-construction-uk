# Vercel Hobby usage: what's using it, and what changed (2026-12-02)

## 30-day usage at the time

| Metric | Used | Limit | % |
|---|---|---|---|
| Fluid Active CPU | 3h 30m | 4h | **88%** |
| Fast Origin Transfer | 8.11 GB | 10 GB | **81%** |
| ISR Reads | 702K | 1M | **70%** |
| ISR Writes | 110K | 200K | 55% |
| Image Optimization Cache Reads | 139K | 300K | 46% |
| CDN Requests | 216K | 1M | 22% |
| Image Optimization Transformations | 908 | 5K | 18% |
| Image Optimization Cache Writes | 13K | 100K | 13% |
| Function Invocations | 116K | 1M | 12% |
| Fast Data Transfer | 10.41 GB | 100 GB | 10% |

The three that will run out first are **Active CPU, Fast Origin Transfer and
ISR Reads**. Visitor bandwidth (Fast Data Transfer) and request counts are far
from their limits.

**ISR reads and writes are counted in 8 KB units, not per page.** So their
cost grows with page size: one read of a 450 KB page is about 56 units.
Smaller pages directly lower ISR Reads, ISR Writes and Fast Origin Transfer.

## Where the evidence comes from

- **Request logs:** `vercel logs` for one hour (14:42 to 15:41, 537
  requests). On Hobby the CLI only keeps about an hour, so this is a sample,
  not the whole month. Someone was editing in the panel during that hour.
- **The site's own database:** the save history, which shows 189+ admin saves
  in 30 days, and the 404 log.
- **Payload analysis:** every page's HTML and the hidden React data inside it.
- **Page sizes:** headless Chromium loading 18 pages and scrolling to the
  bottom, before (live site) and after (local production build).

## 1. What was using the limits, and why

### A. The admin panel was rendering itself in the background (Active CPU, Origin Transfer)

Every admin page is rendered on demand; nothing in `/admin` is cached. The
panel used `next/link`, which prefetches each link as it comes on screen. So
every page load in the panel also rendered all ~10 sidebar pages (dashboard,
content, services, locations, projects, blog, authors, pages, ...), plus
every row of lists like Services or Blog. Each was a full render with
database queries, sent back through Vercel.

In the sampled hour:
- **315 of the 537 requests were `/admin`.**
- **About 240 of the 262 admin renders were these background prefetches.** The
  logs show bursts of 9 sidebar pages within one second, faster than anyone
  can click.
- The month's save history fits: 128 location + service saves, 44 blog saves,
  78 saves on 29 November alone.
- Each save also refreshed the panel, which set off the burst again.

**This was the biggest Active CPU cost.** Visitor pages were mostly served
from the CDN cache in the same hour (161 hits against 7 misses).

### B. A 148 KB copy of the whole site's content inside every page (ISR, Origin Transfer)

The header menu is a browser component, so everything it receives is written
into the page. It received the entire `siteConfig`: every service, location
and project **with its full body, FAQs and pricing**, just to list their
names. That added 148 KB to the HTML of every page except the landing
pages, about a third to half of each page.

`/blog` was worse. The listing (for its search box) received **every post
with its full article body**: 850 KB, making the page 1.35 MB.

Because ISR is billed per 8 KB, this bloat was multiplied into every ISR
read (each CDN miss), every ISR write (each page rebuild after a save or a
deploy), and the origin transfer between them.

### C. Saves that rebuild many pages (ISR Writes)

Pages stay cached until a save clears them (no timers). Which saves clear what:
- **A location + service save** clears 2 pages (128 this month).
- **A blog save** clears every post and every category page, about 50 pages.
  "Related articles" on other posts can show the edited post (44 saves this
  month).
- **Publish, menu, footer CTA, script and settings saves** clear the whole
  site. Only 9 page-content saves this month, so not the main cost.
- **Each deploy** rebuilds every page.

### D. The proxy ran as a function on almost every request (Invocations, CPU)

`src/proxy.ts`, which sets the CSP and applies admin redirects, ran on every
page view, but also on:
- every hover-prefetch;
- every `/api/track` call, so each page view cost two invocations;
- `robots.txt`, `sitemap.xml` and `llms.txt`.

Each is a small function call, but on every request they add up.

### E. Bots

The 404 log only records visitors who run JavaScript, so it undercounts bots.
The request sample shows a handful of scanner hits per hour (`/wp-login.php…`,
`/wordpress`, `/backup`, `/blog/random-bot-slug-…`). Small for now. Worth
watching as the site grows (see "Next steps").

## 2. What changed (not yet deployed)

| Change | Files | Main effect |
|---|---|---|
| Panel links don't prefetch (`AdminLink`, used by all 28 admin files; a lint rule blocks `next/link` there) | `src/app/admin/_components/AdminLink.tsx`, 28 admin files, `eslint.config.mjs` | Removes ~90% of admin renders while editing: **Active CPU**, Origin Transfer |
| Header gets only menu fields (links + title/slug/name) | `src/components/layout/Header.tsx`, `HeaderClient.tsx` | −148 KB on every page: **ISR Reads/Writes, Origin Transfer** |
| About page gets only `stats` | `src/app/about/*` | Same, on /about |
| Blog listing gets card fields only (`toCardPost`) | `src/app/blog/BlogCard.tsx`, `BlogListing.tsx`, `page.tsx`, `category/[category]/page.tsx` | /blog HTML 1.35 MB → 310 KB |
| Proxy skips prefetches, `/api`, robots/sitemap/llms. `/admin` keeps its own matcher, so a faked prefetch header still can't skip the login | `src/proxy.ts` | Fewer **invocations** and CPU |
| Image widths 15 → 10 (640, 750, 828, 1080, 1440, 1920 + 64–384 for small images) | `next.config.ts`, slider in `ProjectsClient.tsx` | Shorter `srcset`s in every page. A 1440px screen gets the 1440 copy, not 1920 (Cardiff hero 659 → ~360 KB). Fewer image variants to make and cache |
| Test: hand-built slider widths must be allowed ones (Vercel answers 400 otherwise) | `tests/unit/imageWidths.test.ts` | Prevents broken images |

Verified:
- `pnpm check` passes: lint 0 errors, typecheck clean, 240/240 tests.
- In a local production build:
  - `/admin` with a faked prefetch header still redirects to the login page;
  - pages still get the CSP, and `/api` no longer goes through the proxy;
  - the redirect table still 301s;
  - the Services menu lists all 11 services;
  - blog search works ("heat pump" returns 10).

## 3. Where images are served from: a mix

- **Cloudinary:** 90 image URLs in the database (blog covers, hero images,
  uploads from the panel). Resized and converted by Cloudinary through the
  custom loader. Cloudinary is on its Free plan at **1.94 of 25 credits
  (7.8%)** this month, so it has plenty of room.
- **`/public` through Vercel's optimizer (`/_next/image`):** 46 paths in the
  database (project before/after photos, area photos, accreditation logos,
  review avatars) and 10 in code (logo, finance logos). These are what use
  the Image Optimization allowance.
- **`/public` served as-is:** the CSS background photos (`footer-bg.webp`,
  `Solar-field-bg.avif`, `form-bg.avif`) and `/animations/*.svg`.

So most of the *bytes* visitors download from Vercel are `/public` images:
2.0 MB of the homepage's 2.3 MB. They come from the CDN cache and count
toward Fast Data Transfer (10%) and Image Optimization (46% at most), not the
tight metrics. Moving those 46 database images to Cloudinary would take image
optimisation off Vercel almost entirely. It's a content migration, so I
haven't done it; see "Next steps".

## 4. Page sizes, before and after (KB)

Measured on 18 pages at 1440px, scrolled to the bottom, with a fresh visitor
who hasn't accepted cookies.
- **Before** = the live site.
- **After** = a local production build of these changes. Its `/_next/image`
  files were fetched from the live site, so images compare like for like.
  The few at the new 1440 width, which live doesn't allow yet, were made the
  way Next's optimizer makes them (sharp, WebP, q75).
- HTML, JS and CSS sizes are Brotli-compressed the same way for both runs.
- **"HTML (uncompressed)" is the closest to what ISR stores and counts** in
  8 KB units.
- **JS, CSS and fonts didn't change** (code only shifts the HTML). Their
  columns show one number.

| Page | HTML (uncompressed) | HTML (sent) | JS | CSS | Fonts | Images from Vercel | **Total from Vercel** | Cloudinary | Third-party |
|---|---|---|---|---|---|---|---|---|---|
| `/` | 435 → 273 | 62 → 29 | 171 | 14 | 81 | 1,999 → 2,001 | **2,333 → 2,296** (-2%) | 164 | 833 |
| `/about` | 280 → 124 | 52 → 17 | 156 | 14 | 81 | 145 | **453 → 413** (-9%) | 113 | 833 |
| `/services` | 301 → 155 | 51 → 20 | 156 | 14 | 81 | 1,174 | **1,481 → 1,444** (-3%) | 0 | 831 |
| `/services/solar-pv-installations` | 442 → 273 | 63 → 29 | 172 | 14 | 81 | 1,176 → 1,092 | **1,512 → 1,389** (-8%) | 11 | 833 |
| `/locations` | 261 → 105 | 48 → 13 | 152 | 14 | 81 | 651 | **952 → 911** (-4%) | 0 | 833 |
| `/locations/cardiff` | 427 → 258 | 62 → 28 | 174 | 14 | 81 | 1,327 → 1,031 | **1,663 → 1,329** (-20%) | 11 | 833 |
| `/locations/cardiff/solar-pv-installations` | 455 → 286 | 66 → 31 | 172 | 14 | 81 | 1,170 → 1,092 | **1,867 → 1,390** (-26%) | 11 | 833 |
| `/projects` | 275 → 126 | 49 → 16 | 154 | 14 | 81 | 1,030 | **1,333 → 1,294** (-3%) | 0 | 833 |
| `/projects/solar-pv-installation` | 420 → 251 | 62 → 28 | 172 | 14 | 81 | 1,275 → 1,196 | **1,609 → 1,491** (-7%) | 11 | 833 |
| `/blog` | 1,350 → 310 | 275 → 27 | 159 | 14 | 81 | 442 | **977 → 723** (-26%) | 1,384 | 833 |
| `/blog/category/energy-efficiency` | 298 → 118 | 59 → 16 | 159 | 14 | 81 | 442 | **760 → 712** (-6%) | 25 | 833 |
| `/blog/why-your-energy-bills-keep-rising` | 496 → 336 | 65 → 29 | 152 | 14 | 81 | 145 | **463 → 422** (-9%) | 238 | 833 |
| `/contact` | 257 → 102 | 49 → 14 | 158 | 14 | 81 | 442 | **750 → 709** (-5%) | 0 | 1,506 |
| `/finance` | 264 → 108 | 49 → 13 | 152 | 14 | 81 | 153 | **454 → 413** (-9%) | 2 | 833 |
| `/finance/ideal4finance` | 278 → 121 | 50 → 15 | 153 | 14 | 81 | 145 | **450 → 409** (-9%) | 2 | 833 |
| `/lp/air-source-heat-pumps` | 254 → 241 | 24 | 167 | 14 | 81 | 365 → 284 | **749 → 570** (-24%) | 9 | 521 |
| `/lp/kitchen-renovation` | 346 → 329 | 26 | 167 | 14 | 81 | 402 → 357 | **699 → 645** (-8%) | 11 | 521 |
| `/privacy` | 259 → 104 | 49 → 14 | 152 | 14 | 81 | 145 | **447 → 407** (-9%) | 0 | 833 |
| **All 18 pages** | **7,096 → 3,621** (-49%) | **1,161 → 388** (-67%) | | | | | **18,952 → 16,968** (-10%) | | |

What this means:
- **HTML stored per page roughly halved (-49%).** ISR reads, ISR writes and
  the origin transfer for pages all scale with it.
- **What a visitor downloads from Vercel fell 10%**, mostly from HTML and
  right-sized hero photos. The rest is images, which sit in the CDN cache and
  don't touch the tight limits.
- **Third-party (Google, Meta, chat widget) is 0.5–1.5 MB a page.** It costs
  visitors load time but costs Vercel nothing.
- **Landing pages barely change in HTML:** they never had the big header.

## 5. Expected effect on the limits

These are estimates; check them on the Usage page about a week after
deploying.

- **Active CPU:** the biggest drop. Panel editing no longer renders ~10 extra
  pages per click, and prefetches and `/api/track` no longer invoke the
  proxy.
- **Fast Origin Transfer and ISR Reads/Writes:** roughly halved per page
  served from or written to ISR. `/blog` and its categories drop by far more.
- **Image Optimization:** fewer widths means fewer variants per image.

**A deploy rebuilds every page once (ISR writes),** now at about half the
size. Batch changes into fewer deploys where you can.

## 6. Vercel dashboard: what to screenshot

The CLI's `vercel usage` and `vercel metrics` need a paid plan, and request
logs only go back about an hour on Hobby. **Vercel Web Analytics was added
the same day** (`src/components/site/VercelAnalytics.tsx`; admin page views
dropped, query strings cut to `utm_*`). It needs switching on in the project's
Analytics tab, and only has data from the deploy onwards. Hobby includes 50K
events a month. Before that, visitor analytics came only from GA4 and Clarity.

Screenshot these (last 30 days), ideally once now and once a week after
deploying:

1. **Usage**, then **Fluid Active CPU**: the per-day chart and the
   per-function / per-route list under it. Spikes on editing days (e.g. 29
   Nov) confirm the panel was the cost.
2. **Usage**, then **Fast Origin Transfer**: the per-day chart and its
   breakdown (functions vs ISR vs image optimization).
3. **Usage**, then **ISR Reads** and **ISR Writes**: per day, and the
   per-path list if it shows one.
4. **Observability**, then **Edge Requests** (or Requests): top paths, and
   the bot/human split if offered. That shows how much is crawlers.
5. **Firewall**, then traffic overview: whether bots are being challenged.

## 7. Next steps (not done)

1. **Deploy and recheck in a week.** Production builds the same code, so no
   migration is needed for these changes.
2. **Move the 46 `/public` images in the database to Cloudinary.** This
   removes Vercel image optimisation almost entirely, at about 8% of
   Cloudinary's free credits. It's a content migration with Version History
   snapshots; about an hour's work.
3. **Narrow what a blog save clears.** Today it clears every post (~50 pages)
   for "Related articles". Clearing only the posts that show the edited one
   would make blog editing much cheaper.
4. **If crawlers grow:** turn on Vercel Firewall's bot protection / AI bots
   rule (free on Hobby), and consider the robots.txt AI-crawler block preset
   already in the panel.
5. **Edit in bursts, publish once.** Every site-wide save (menus, footer CTA,
   scripts, settings, Publish) rebuilds every page as it's next visited.

# CLAUDE.md

Greentek Energy — a UK construction / renewable-energy contractor site (West Midlands & Wales).
It is not a brochure site: it is a **Next.js 16 front end over a MongoDB-backed CMS**, with a
full self-serve admin panel, a technical-SEO control surface, a multi-step lead-capture funnel,
and consent-gated analytics. Almost nothing the client sees is hard-coded.

## Commands

```bash
pnpm dev                  # next dev
pnpm build && pnpm start  # production; e2e runs against this
pnpm check                # lint + typecheck + unit tests  ← run before calling work done
pnpm test                 # vitest, tests/unit (no network/db/email — all mocked)
pnpm test:e2e             # playwright, tests/e2e (needs a prod build on :3002)
pnpm typecheck            # tsc --noEmit  AND  tsc -p tests/tsconfig.json
pnpm preflight            # env-var audit before deploying
pnpm db:indexes           # idempotent; run after deploy
pnpm seed:page-content    # required or public pages throw (see getPageContent)
pnpm seed:service-location-content
pnpm seed:service-seo-content  # problem sections + service/combo FAQs + homepage FAQ draft.
                               # DRY RUN unless --write; only fills empty fields
pnpm seed:combo-body           # long-form body for the 66 location + service pages
                               # DRY RUN unless --write; only fills empty bodies
pnpm seed:location-faqs        # 7 local FAQs per location page; DRY RUN unless --write
pnpm migrate              # one-off src/data/*.json → Mongo
```

Package manager is **pnpm** (see `packageManager` + `pnpm-workspace.yaml`). Node >= 20.

## Architecture in one pass

```
request → src/proxy.ts (Node runtime, runs on nearly everything)
            ├─ /admin/*  → session-cookie gate, else redirect to /admin/login
            ├─ else      → admin-managed redirect table (301/302/307/410, wildcards, hit counter)
            └─ always    → Content-Security-Policy built per request from the admin's allowlist
          ↓
        page.tsx → lib/cms.ts (React `cache`, one Mongo round trip per request)
          ↓
        lib/db/*.ts  ← every collection accessor; getDb() caches the client (global in dev, HMR-safe)
```

**Key rule:** the CSP is deliberately *absent* from `next.config.ts`. Browsers intersect two CSP
headers, so a static one would neuter the dynamic one in `proxy.ts` and silently kill every
admin-added tag. Don't add one back.

### Content model (`src/data/*.ts` are types only; the data lives in Mongo)

| Type | Collection | Public route |
|---|---|---|
| `Service` | `services` | `/services/[slug]` |
| `Project` (before/after) | `projects` | `/projects/[slug]` |
| `Location` | `locations` | `/locations/[locationSlug]` |
| `LocationServiceContent` | `locationServiceContent` | `/locations/[loc]/[svc]` — the combinatorial SEO surface |
| `BlogPost` | `blogPosts` | `/blog/[slug]` |
| `SitePage` | `pages` | `/[slug]` — catch-all for admin-created pages |
| `PageContentMap` blocks | `pageContent` | shared sections, keyed (`home-hero`, `faq`, …) |
| `SiteConfig` | `siteSettings` | company details, overlaid with `menus` for nav |

`ContentBlock` (`src/data/content.ts`) is the shared long-form body shape for services, locations,
pages and posts. Block types: heading, paragraph, list, image, quote, cta and **table** (added
2026-09-30: `rows` of sanitized cells + `headerRow` + `caption`, rendered as a real `<table>` so
search engines can lift it; cells are plain-text inputs in `TableBlockEditor` — one rich-text
toolbar per cell was too heavy — with paste-from-spreadsheet; `parseTableRows` caps 40×8 and
trims empty rows/columns). `FaqItem` arrays attach to any of them and are rendered *and* marked up as
FAQPage schema from the same source.

`RESERVED_SLUGS` in `src/data/pages.ts` blocks admin pages that a static route would shadow.

### The draft/publish split — only for page content

`pageContent` docs hold **both** `draft` and `published`. Public pages read `published`
(`getPageContent`, which *throws* if unseeded — a loud failure beats a blank section); the admin
edits `draft` and clicks **Publish Changes** in the sidebar (badge = dirty count).
Everything else — services, pages, posts, settings — goes live on save.

### Caching & revalidation

Event-driven, no timers. A save clears exactly what it changed via `lib/revalidate.ts`. When the
panel runs somewhere other than the live host, it pushes to `/api/revalidate` using the shared
`REVALIDATE_SECRET`; the admin layout warns loudly when that isn't configured. The push goes to
`resolveLiveSiteUrl()` (`LIVE_SITE_URL`, else `SITE_URL`, else production — **never localhost**),
not `SITE_URL`: `.env.local`'s localhost canonical once made the local panel think it *was* the
live site, so every save updated Mongo while production kept its old HTML. The combo save
reports a failed push instead of "Saved". "Refresh live site"
on the dashboard is the manual escape hatch.

### The host is `https://www.greentekenergy.co.uk` (decided 2026-09-29)

The Search Console property is `www`, and `NEXT_PUBLIC_SITE_URL` (canonicals, sitemap, robots,
schema) is `www`. Until 2026-09-29 Vercel served the **bare domain** and 307'd `www` to it, so
every URL Google was given redirected away from itself and **nothing was indexed**. The Vercel
domain setting must stay: `www` primary, apex → `www` with a permanent redirect. Don't set a
per-page canonical to the bare domain, and don't add host redirects to the admin redirects
table — it matches paths, not hosts (the one that was added had 0 hits). Own-site links in rich
text are saved as relative paths (`toRelativeIfOwnSite` in `lib/richText.ts`), so body copy
can't pin a host; the 45 existing absolute ones were rewritten on 2026-09-29.

## Feature areas

**Admin panel** (`/admin`). Single account, HMAC-signed 12h cookie (`lib/auth.ts`,
`timingSafeEqual` throughout). Every write is a server action in `src/app/admin/_actions/*`.

**Organised by page, by the owner's decision** — the editor picks a page, then a section on it.
Sidebar (`_components/AdminNav.tsx`, active item highlighted) groups: **Pages** (All pages, Home,
About, Services, Locations, Projects, Blog, Other pages, Shared sections) · **Site-wide** (Menus,
Footer CTA, Company settings) · **SEO** · **Media & tracking**.
- Fixed pages: `/admin/content` (hub) → `/admin/content/[pageId]` lists that page's
  `pageContent` blocks **in render order** → block editor `/admin/page-content/[key]`, which says
  every page the block appears on. The map is `data/adminPages.ts` `CONTENT_PAGES`; keep its order
  in step with the page's JSX. A unit test fails if a block is on no page (or `UNUSED_BLOCKS`).
  `/admin/page-content` (the old flat list) redirects to the hub.
- Pages in sets each have their own editor URL: `/admin/services/[slug]`,
  `/admin/locations/[slug]`, `/admin/locations/[loc]/services/[svc]` (the old
  `…/service-content` list redirects). Saves return to that editor. Service ↔ its six area
  versions ↔ the area's eleven services are cross-linked (`PageLinkGrid`, "Own copy"/"Defaults").
- Those three editors use `_components/editor/EditorLayout.tsx`: numbered sections **in the live
  page's order**, a sticky section menu and a sticky Save bar. Each section holds its copy *and*
  its headings — `LABEL_GROUPS` (`data/pageSections.ts`) says which labels go in which section; a
  unit test checks each kind's groups cover `LABELS_BY_KIND` exactly once, because a label the
  form doesn't render posts blank and is wiped on save. `PageSectionsEditor` (all labels in one
  box) survives only for projects.
- Verified 2026-09-28 by saving the Cardiff heat-pump combo, the heat-pump service and Cardiff
  unchanged and diffing Mongo: nothing lost.
- **Focus keyword — panel only, never on the site.** A note for the SEO person of the keyword a
  page is optimised for, in its own `focusKeywords` collection keyed by public path
  (`lib/db/focusKeywords.ts`). Nothing public imports it — keep it that way, don't move it onto
  the service/location/SEO docs. `FocusKeywordBox` (own form + Save, so it must sit *outside* an
  editor's main form) is on the service, location, combo, Home/About/listing-page and Page SEO
  editors; the Page SEO list shows each page's keyword. Its save doesn't revalidate — no public
  page changes.

**SEO.** Meta title/description is **one field per page** (2026-10-12, owner's decision): pages
with a record (services, locations, combos, blog posts, admin pages) keep it as
`metaTitle`/`metaDescription` on that record, and Page SEO reads/writes those same fields
(`lib/db/pageMeta.ts`) — it no longer stores a title/description for them. Fixed pages (home,
about, listings, projects) have no record field, so Page SEO's own `title`/`description` stay
theirs. The 22 Page SEO copies were moved onto the records by `scripts/migrate-page-seo-meta.ts`
(all 25 overridden pages verified identical live before/after). Resolution: own meta → Page SEO
override → site-wide template → computed default (`lib/seo.ts` `withSeoOverride`); every other
field is override → template → page. Blog posts and admin pages are now listed in Page SEO
(`routes.ts`). Until 2026-10-12 the own meta went *through* the
template, so blog titles got a second "| Greentek Construction" and the location/combo templates
discarded it (Cardiff's live title was "in Cardiff | Greentek Construction"). Templates use
`%token%` placeholders and `applyTemplate` tidies orphaned separators/connecting words when a token
is empty. Also: JSON-LD (`lib/structuredData.ts` + admin `SchemaBuilder` per route, with
`replaceDefault`), breadcrumbs emitted with matching BreadcrumbList markup, sitemap that drops
noindex pages automatically, editable `robots.txt` (incl. a one-click AI-crawler block preset) and
a generated `llms.txt`, internal-link *suggestions* (never auto-inserted, by design).

**Lead capture.** Two forms post to `/api/quote-request`: the 4-step hero form
(`HeroQuoteForm.tsx`, job → property/budget → photos → contact last) and the full contact form
(`CtaSection.tsx`); `source` distinguishes them. Enquiries get a sequential number from a Mongo
counter.

`HeroQuoteForm` takes an optional `fixedService` — on a page about one service the project-type
switch and service dropdown are replaced by a read-only confirmation, and step 1 becomes postcode
only. `PageQuoteHero` (+ `PageQuoteHeroClient`) wraps that form in the homepage hero's layout and
is used by `/services/[slug]`, `/locations/[locationSlug]` and `/locations/[loc]/[svc]`, with
`FinanceBanner` immediately below it on all three. The Trustpilot figures and the form's
heading/subheading are read from the `home-hero` block, so one panel screen drives the badge on
all 77 pages. Hero background is `heroImage || image` on the service/location record. Photos go **straight from the phone to Cloudinary** via a signed upload
(`/api/quote-upload`) — folder, formats and a `c_limit,w_2000,q_auto:good,f_jpg` transform are all
inside the signature, so the browser can't widen them. Caps at three levels (per enquiry, per IP
per window, per day). Photos from forms that were never sent are swept opportunistically on later
uploads. `/api/quote-request` re-validates every photo URL against that enquiry's own folder before
putting it in an email. Email via Gmail SMTP (`lib/mailer.ts`), everything HTML-escaped.

**Analytics & consent.** Cookie consent in a first-party cookie (`gt_consent`, versioned) so API
routes can read it too — the server never forwards an event the visitor didn't agree to.
Google Consent Mode defaults are set inline at the top of `<head>` before any tag. Admin-added
snippets render as `type="text/plain"` placeholders and are promoted to real scripts only once
their category is allowed (`lib/consentScripts.ts`, preserving load order). Meta events go through
both the browser pixel and the Conversions API with a **shared event id** for dedup; `/api/track`
is public so it accepts only an event allowlist and five safe `custom_data` keys — **`Lead` can
never be posted from the browser**, it is sent server-to-server once an enquiry is really received.

**Images.** Custom Next loader (`lib/imageLoader.ts`) sends Cloudinary URLs to Cloudinary for
resize/format, chaining our transform *after* any hand-pasted one rather than merging. Non-
Cloudinary files fall through to Next's optimizer (and are served raw in dev, where `/_next/image`
doesn't exist with a custom loader). Delivery settings (quality, `f_auto`, max width, `dpr_auto`)
are admin-controlled and pushed into module state by `ImageDeliveryProvider` on both server and
client so srcSets match. `lib/mediaUsage.ts` answers "which images still have no alt text".

**Service pages** (`/services/[slug]`) run: hero → finance banner → `ProblemSection`
(`service.problem`, editable in the service form; also shown on every location + service page) →
What's Included → content → stats → `ProjectCaseStudy` → FAQs + quote form → process →
accreditations. The case study is `service.caseStudyProject` (picked in the panel) or else the
service's first linked project — **never an unrelated fallback**, so a service with neither shows
none. There is no project card grid and no "Other Services" section, by the owner's decision.

**Per-page editing is the SEO person's job, by the owner's decision** — on service, location and
location + service pages no visible wording should be fixed in code. Every heading, label, button
and hero line goes through `SECTION_LABEL_KEYS` (`data/pageSections.ts`); `LABELS_BY_KIND` decides
which fields each page's `PageSectionsEditor` offers, so it never shows a field the page doesn't
render. Adding a label means adding the key there, its field in `PageSectionsEditor`, and reading
it on the page — the unit test fails if a key is offered nowhere.

**Hero H1 = one field + an optional highlight** (`heroHeading` / `heroHighlight`, on services,
locations and combos). The heading is the *whole* H1; the highlight is a phrase *inside* it shown
in green (`lib/heroHeading.ts` `splitHeading`, case-insensitive, first match). Blank or not found
= plain white — never appended. Only an unedited heading keeps the location name green, so the
default look didn't change. (It used to be heading + an appended highlight that fell back to the
location name, so a rewritten H1 got "Cardiff" tacked on the end.)

**Inherited sections: editing them is enough — there is no tick box.** Problem, pricing
(combos, from their service) and process/stats (every page, from the service or the shared
block) are pre-filled with the inherited copy. On save, `_actions/inheritance.ts`
`ownOrInherited` keeps what *differs* from the inherited copy as the page's own and drops what
matches, so an untouched section keeps following. Comparison goes through `canon*`, which
undoes what a form round trip changes (CRLF, trimming, default button labels, slot counts) —
otherwise every save would freeze a copy. A "Go back to …'s version" box (`resetProblem`,
`resetPricing`, `resetProcess`, `resetStats`) appears once a page has its own. **Why:** there
used to be an "its own" tick box, and edits made without ticking it were silently discarded —
five Cardiff combos lost their problem/pricing edits that way before 2026-09-30.

**Also per page (2026-09-30 audit of what was still shared):** the hero's quote-form heading /
subheading and both hero buttons, and the finance strip's text (label keys `formHeading`,
`formSubheading`, `heroCallLabel`, `heroWhatsappLabel`, `financeHeading`);
**which reviews** the testimonials section shows (`sections.reviews`, keys from `reviewKey` =
name + start of quote, picked from the shared list in `ReviewPicker` — never per-page review
text; combos inherit the service's pick); and on combos **which services** the "Other services"
cards show + their link text (`otherServices`, `otherServicesLinkLabel`, default = first four
others via `lib/otherServices.ts`). Selections are stored only when they differ from what's
inherited. Still shared by design: accreditation logos and the rating badge. A unit test now
also checks each editor renders every one of its label groups.

**Location pages** (`/locations/[slug]`): hero → finance → service cards → areas covered →
body → stats → case study (`location.caseStudyProject`, picked in the panel; projects have no
location, so **no automatic pick**) → testimonials → process → FAQs → CTA → accreditations.

**Location + service pages** (`/locations/[loc]/[svc]`, edited at Admin → Locations → Service
content) can override, per page: meta, hero H1 (both halves), intro, local note, hero image,
problem section, highlights, nearby-areas line, a long-form body, case study, pricing section,
footer links, FAQs, the shared labels/process/stats, and **their own card on the location page**
(the card title is the internal link's anchor text). Every field falls back to the service (or
the templated default) when blank. Labels inherit from the service, except case-study wording,
which only carries over when the combo shows the same project as the service. The service's own body is
never shown there, by design (it would duplicate `/services/[slug]`). Problem/pricing editors and
readers are shared with the service form (`ServiceSectionFields.tsx`, `_actions/serviceSections.ts`).
The admin save *replaces* the doc (`replaceLocationServiceContent`, snapshotted in Version History)
and deletes it when nothing is overridden; seed scripts keep the `$set` upsert so they can't wipe
hand-written fields.

**Blog** (`/blog`, `/blog/category/[category]`, both via `BlogListing.tsx`): search across the top
(client-side, within the page's posts), categories card on the left (chips on phones), post
cards on the right, then the quote `CtaSection` — the old "Follow on Instagram" block was
removed 2026-09-30 by the owner's request. Categories are **real pages**, not an in-page filter,
so each is crawlable: the slug is derived from the post's free-text `category`
(`lib/blogCategories.ts`), so there's no category list to maintain; they're in `routes.ts`
(Page SEO) and the sitemap, and a post save revalidates all of them. Unknown category → 404.
**Single post** (`/blog/[slug]`): hero = category (links to its page) + date + H1 title only —
the excerpt is for cards and the meta description, never shown on the post. Then the cover
image with the **table of contents** on the right (sticky beside the article on desktop,
collapsible under the image on phones), then the body. No green borders on this page. The
contents come from `lib/toc.ts`: `headingAnchors` gives every heading its id and is used by
both `ContentBlocks` and `buildToc`, so a contents link can't miss its heading. Per post
(`post.toc`: on/off, title, depth H2…H6, default H2–H3) and per heading (`tocLabel`,
`tocHidden`, stored on the heading block) — edited in the blog form's Table of contents panel
(`TocPanel`, only when `ContentBlocksEditor` gets a `toc` prop). Headings are H1–H6 everywhere;
H1 is offered because the owner asked, with a warning (the title is already the H1).
`updateBlogPost` `$unset`s `toc`/`instagramUrl` when the form omits them, or resetting them
would leave the old value live.
Blog cards use `coverImage` (portrait 4:5); the post page uses `heroImage` (landscape 16:9,
falls back to `coverImage`), both `object-cover` centred. The post's in-body "cta" blocks are
not rendered (`ContentBlocks omit`) and not offered in the blog editor — Next Steps has Contact
Us — and the Instagram field/sections are gone.
**Related articles** (2026-10-12): three `BlogCard`s (shared with the listing) in a full-width
row after the article. Slots picked per post in the blog form (`relatedPosts`, slugs; blank =
Automatic) come first, the rest are the newest in the same category, then newest anywhere
(`lib/relatedPosts.ts`). A post save revalidates every post; a slug rename rewrites references.
Lists in `ContentBlocks` are `list-outside` (hanging indent); bold in a post body is pure white.
**Authors** (added 2026-09-30): own `authors` collection (`lib/db/authors.ts`, type
`data/authors.ts`), managed at Admin → Blog authors (`/admin/authors`); a post picks one via
`authorSlug`, which renders `AuthorBox` after the body and makes the BlogPosting schema author a
`Person` (else the company). The id comes from the name at creation and never changes, so a
rename keeps their posts; deleting an author unlinks their posts first. Saving an author
revalidates every post. No version history for authors (no restore support for that scope).
Locally `next start` 404s every `/_next/image` URL (logo, covers) — that's the custom loader
without Vercel's optimizer, not a bug; live it's 200.

**Finance** (2026-10-06): two credit brokers, presented equally — Ideal4Finance and Phoenix
Financial Consultants. `/finance` is an overview with one identical card per provider (each
with its own risk warning and **mandatory disclosure**); `/finance/[provider]`
(`ideal4finance`, `phoenix`) is one route/layout for both, and only Ideal4Finance adds its
published rates/example/calculator (`IdealRates.tsx`) — Phoenix publishes none, so none are
shown rather than invented. Each provider's wording is a `pageContent` block
(`finance-ideal4finance`, `finance-phoenix`, same `FinanceProviderForm`), edited under Pages →
Finance pages; risk warning and disclosure are **plain text, shown verbatim** (regulatory
wording — don't make them rich text or reword them in code). Provider list:
`lib/financeProviders.ts` (pages, header Finance dropdown, `routes.ts`, sitemap). The finance
strip under every hero shows both logos (`logo2`/`provider2Name` on `finance-banner`), **each
linking to its provider's page** (`logoHref`/`logo2Href`, blank = `/finance/<provider>`) — the
strip's "Explore financing options" link was removed 2026-10-06 by the owner's request; Phoenix's
logo is `public/images/finance/phoenix-logo.png`. Phoenix's disclosure text is pinned by a unit
test. The sitemap keeps its own `STATIC_ROUTES` list (not `routes.ts`) — add fixed pages there too.
`getDb()` no longer caches a *failed* connection (a DNS blip used to break every request until
restart).

**Ad landing pages** (2026-10-13): `/lp/kitchen-renovation`, `/lp/bathroom-renovation`
(`lib/landingPages.ts`). For paid traffic only: **noindex, not in the sitemap**, no menu or
breadcrumbs (`LandingHeader` = offer strip + logo + phone + quote button), footer without its CTA
banner. **v2, same day**, after the owner compared v1 with fairwaylawns.com and
legendaryacademy.ca: a *light* page (the rest of the site is dark), bright split hero with buttons
(no form over a photo), three reviews, real before/after cards, problem, review wall, benefit
ticker, image/text blocks, prices, guarantee, steps, stats, FAQs, then the form on a photo. Every
`data-quote` button opens **one pop-up form** (`QuoteModal`, `HeroQuoteForm idPrefix="quote"`);
without JS they link to `#quote`, the inline copy. Phones get `StickyQuoteBar`. All wording is one
`pageContent` block each (`lp-kitchen-renovation`, `lp-bathroom-renovation`, `LandingPageForm`,
draft → publish); defaults in `data/landingDefaults.ts` (own photos only — the "Examples" folder
and the polished living-room / full-home images look like stock; finished "after" shots only, never a
mid-build one — owner, 2026-10-13). The page and the panel read
the block through `withLandingDefaults`, so a field a stored doc lacks renders its default.
**v1 was seeded to production** (commit b43f2d7, unedited — checked); after deploying v2 run
`pnpm migrate:landing-v2 --write` (dry run without the flag; only touches v1-shaped docs, snapshots
to Version History first). Prices are **brackets, never a job's price** (that comes after the survey), set by the owner
2026-10-13: bathrooms start from £2,999 (£2,999–£5,999 / £6,000–£9,999 / £10,000+), kitchens from
£4,999 (£4,999–£9,999 / £10,000–£19,999 / £20,000+). The same brackets are the budget question in
both quote forms whenever the service is a bathroom or kitchen (`serviceBudgetOptions` in
`lib/quoteForm.ts`; earlier bands stay in `retiredBudgetOptions` so old enquiries are named); unit
tests pin the figures. **Every other service page has its own bands too** (2026-11-02, a unit test
requires it): those figures follow published UK cost guides (heat pumps after the grant) and await the
owner's confirmation. The first band is the floor (e.g. loft insulation "Under £1,200"), never
anything lower: people pick the first option, so it reads the wallet without undercutting. The whole-project bands remain only for "multiple" / "not sure". **Every quote form asks
for the property address** (2026-11-02, owner), required in the browser; the API keeps it optional. Project cards lead with the "after" photo, the "before" as a small inset;
the review wall shows three reviews.
**Energy pages (2026-10-23):** `/lp/solar-panels` and `/lp/air-source-heat-pumps` on the same
template (`lp-solar-panels`, `lp-air-source-heat-pumps`; services `energy_solar_pv` /
`energy_heat_pump`). Copy is drawn from the live service pages' own claims (MCS, brands, SEG,
room-by-room heat loss) — **no prices** until the owner gives them (pricing
section hidden while `pricingTiers` is empty; a test pins that). The heat pump page *does* name
the **Boiler Upgrade Scheme** (2026-10-29, owner's request): a grant section after the reviews
strip (`grant*` fields, blank = hidden, so other pages don't show it) and FAQs on how much / who
qualifies / who applies / MCS / extra costs. Figures are gov.uk's, checked that day: £7,500; +£1,500
(£9,000) for oil/LPG homes with no mains gas until March 2027; **no EPC needed since 28 April
2026**; the MCS installer applies and the grant comes off the price. A test pins them — re-check
gov.uk when the scheme changes. Production was seeded with the earlier copy, so after deploying run
`pnpm migrate:heat-pump-grant --write` (dry run without; per field, only unedited copy). The hero
is grant-led ("Check if you can get £7,500 off a heat pump", "Check my grant" buttons); £7,500
leads and £9,000 is always named with its condition, never "up to £9,000" (ASA) — a test pins it.
**Christmas offer** (2026-10-29): "20% off until Christmas" badge (`promoText`/`promoEnds`, hero +
closing section) on every landing page except heat pumps. `PromoBadge` hides itself in the browser
after the end date, because these pages are static and outlive their build; `lib/promo.ts`
`promoActive` is shared with the server page (a client file's export can't be called there). Their only photos are
`projects/Solar/*` and `projects/Heating/*`; the solar pair is byte-identical to files in the
"Examples" folder, so swap in real install photos when there are some. Need `pnpm
seed:page-content` (insert-only) or they 500.
**Heat pump form (2026-10-29):** on `/lp/air-source-heat-pumps` only, `HeroQuoteForm heatPump`
asks the grant questions in place of property type + budget — current heating + home type (step 1,
dropdowns), owner (required), main reason, timeline — plus the address. No EPC question (not
needed since April 2026). Lists in `lib/quoteForm.ts`,
mirroring the Meta lead form. The email adds a **Grant check** row and a `[Grant: …]` subject tag
from `lib/grantCheck.ts` (owner, fossil-fuel heating, not a Scotland/NI postcode; oil/LPG flagged
for the £9,000 uplift) — inbox sorting only, never shown on the site. Every `HeroQuoteForm` now
checks the email's shape (with a "Did you mean …?" for common domain typos) and that the phone is a
UK number. **All four steps share one grid cell** (inactive ones `invisible` + `inert`), so the
card keeps the tallest step's height and the buttons don't move; on one-service pages property type
+ owner moved to step 1 (step 2 = timing & budget) so step 1 isn't nearly empty. No "Your enquiry"
box on one-service pages (owner: useless — the heading names the service).
**Hero grant quiz (2026-11-04)**, after Aira / British Gas / Octopus / E.ON Next entered the heat pump
auction and out-converted us — all ask one easy thing *on the page* first: `GrantQuiz` is its own section
after the hero + reviews strip (owner: not in the hero; the hero's main button scrolls to it) on
`/lp/air-source-heat-pumps` only — four tap-a-tile questions (heating, home type, owner,
timeline; each tap moves on), postcode, then contact. Same option lists/payload as `HeroQuoteForm
heatPump` minus main reason and photos. Shown while `quizHeading` is set (blank = no quiz; hero button opens the pop-up).
Never tells the visitor whether they qualify. Pop-up and closing form unchanged.
Page order (owner): hero → reviews strip → `proofStats` → quiz. The hero was cut to one line +
short ticks; production needs `pnpm migrate:heat-pump-hero --write` after deploying (dry run without;
only unedited copy). The quiz card shows the rating badge under it on every step, as Aira does.
**One form on that page** (full-page review, 2026-11-04): no pop-up there — `ScrollToQuiz` sends every
`[data-quote]` button to `#grant-quiz`, and the closing section shows a second `GrantQuiz`
(`idPrefix="final"`, `narrow`). The reviews strip shows each review's best sentence
(`lib/reviewHighlight.ts`), not its first 120 characters (which put "…had one two problems…" under
the hero). The "Everything you need, in one job" feature block went (duplicated the included card)
and the MCS block lost its photo (the hero's, again) — both in `migrate:heat-pump-hero`.
Around it, from the same competitor review: `proofStats` (big-figure strip after the reviews, as Aira's
£490/-25°C/15Y), and beside the quiz `includedHeading`/`includedItems` + an optional `costAmount`/
`costLabel` (typical price after the grant, as E.ON/Octopus). All blank = hidden; new fields render
from `landingDefaults` on stored docs, so no migration. Only facts already on the page — guarantee
years, fitting time, typical price and a finance example await the owner. "No EPC" leads because
British Gas's page still says one is needed.
**After reading 16 competitor pages (2026-11-05):** `0% VAT` (installs zero-rated in GB until
31 March 2027) replaced "1 day" in the strip and joined the included list, and a `compare*` table
"Why a local installer beats the national names" sits after the grant section. Its "them" column is
general ("some", "often") and names nobody; each line traces to their own pages (British Gas solar's
partner installers, E.ON's ~35-click footnote, Aira's guarantee = £19.90/month after year one, British
Gas still listing an EPC). Keep it that way — comparative claims must stay provable.
**v3 layout (2026-11-05)** — the owner found every competitor page better, so the heat pump page
(while `quizHeading` is set) leaves the template for `HeatPumpLanding.tsx`: ~11 sections, each
comment naming whose idea it is (British Gas's reasons row + timeline, E.ON's reviews / grant /
two "pay your way" cards, Aira's quiz + closing). Lime only as an accent, one dark band (comparison
+ our promise). **Hero = the old split hero, by the owner's choice** (a full-bleed photo hero was
tried and rejected). `payHeading`/`payOptions` carry no rate or monthly figure (needs a
representative example; the brokers' pages have it, opened in a new tab). Template-only fields
(ticker, features, second stats strip, areas, review wall) aren't shown there. Conversion extras:
`CallbackForm` (name, phone, postcode; `callback: true` is the only enquiry the API accepts without
an email; the team email gets a `[Call back]` subject tag), WhatsApp links, and `Footer minimal`
(no Services/Company link columns, so paid visitors aren't shown ways off the page). Kitchen,
bathroom and solar keep the template until the owner approves v3. Locally `next start` can't serve
`/_next/image`; screenshot scripts reroute it to the original file.
Enquiries arrive with source "Ad landing page — …" and, from the page URL's tags
(`lib/attribution.ts`), the paid click / UTM rows in the email.

**Footer** (rebuilt 2026-10-13, owner: "rethink it"): the Footer CTA is a photo band of its own;
the footer itself is solid `#0b0d0e` with a lime top rule — brand + socials, Services (every
service), Company (the header menu), Get in touch (phone, WhatsApp, email, address), the two
finance disclosures as small print side by side (still verbatim, still equal), then © + company
number + legal links. Its link columns are `<nav>`s, so tests that look for the mobile menu must
exclude `footer nav`.

**Quote form options are one list** (2026-10-13): `heroServiceOptions` in `lib/quoteForm.ts`
is the service list for *both* forms (the full form shows it as optgroups), one option per
service page plus multiple / not sure; `serviceOptionValue(service)` maps a service page to its
option by slug. Both forms ask the same owner / timeline / budget answers. Retired values stay
in `retiredServiceOptions` so old enquiries are still named in emails.

**Google Ads** (Admin → Scripts → Google Ads conversions, `lib/googleAds.ts`): tag `AW-…` plus a
label per action — enquiry (Lead on the thank-you page, `transaction_id` = event id), phone tap,
WhatsApp tap. On the same gtag.js as GA4, which since 2026-10-29 runs in **Consent Mode advanced
mode**: it loads for every visitor with the `<head>` defaults all denied (+ `ads_data_redaction`),
so it's cookieless until consent and conversions/GA4 events from people who decline are modelled.
Switched because Google Ads couldn't detect the tag (its checker never accepts the banner); the
owner chose it knowing the ICO view of cookieless pings is a grey area, and the privacy page says
so. Enhanced conversions still need marketing consent: forms `set user_data` (email/phone, hashed
by gtag) before moving to /thank-you only then. Clarity and panel snippets still wait for consent.
WhatsApp taps are now a Meta/GA `Contact` too.

**Footer CTA** (heading, text, two buttons) is editable at Admin → Footer CTA: a default plus
per-path overrides, where a path ending `/*` covers a section and the most specific match wins
(`lib/footerCta.ts`). It is resolved **in the browser** via `usePathname` (`FooterCta.tsx`)
because the footer is on every statically generated page; reading the path on the server would
make all of them dynamic. Button links can be a URL, or WhatsApp / call built from the company
phone.

**Other.** Version history (5 snapshots per doc, count-capped, restore is itself snapshotted so it
can be undone). 404 logger feeding the redirects screen. Finance page + calculator (Ideal4Finance).
OpenWidget chat. WhatsApp/phone floating actions.

**Bandwidth (measured 2026-09-30):** one homepage visit was ~20 MB / 196 Vercel requests —
14 MB of it the homepage slider's `<img>`s pointing at original 2–6 MB project PNGs, and 129
viewport link prefetches. Fixed: the slider takes a resized `srcSet` from the image loader;
`images.minimumCacheTTL` 30 days and a week's `Cache-Control` on `/images` + `/animations`
(`next.config.ts`); public-site links use `@/components/ui/Link`, which prefetches on
hover/focus/touch instead of on scroll. Keep new public links on that import.

**Vercel Hobby limits (2026-12-02, `docs/vercel-usage.md`):** Active CPU 88%, Fast Origin
Transfer 81%, ISR Reads 70%. ISR is billed per 8 KB, so page size multiplies it. Causes and fixes:
the panel's `next/link` viewport-prefetched every sidebar page (each an uncached render) on every
admin page load, ~240 of 262 admin renders in a sampled hour. The panel now uses
`_components/AdminLink` (prefetch off); a lint rule bans `next/link` under `src/app/admin`, and
`@/components/ui/Link` everywhere else. **Never pass a whole DB record to a client component**:
its props are serialised into every page. `Header` passed all of `siteConfig` (148 KB per page),
`BlogListing` every post body (850 KB); they now get `HeaderNav` / `toCardPost`. The proxy
matcher skips prefetches, `/api`, robots/sitemap/llms; `/admin` has its own matcher with no
exceptions (a faked prefetch header must not skip the login). `images.deviceSizes` is
640/750/828/1080/1440/1920. A hand-built srcSet must use those widths (Vercel 400s others;
`tests/unit/imageWidths.test.ts`). Vercel Web Analytics (`components/site/VercelAnalytics.tsx`,
cookieless, same-origin) drops `/admin` views and every query param but `utm_*`; the proxy
skips `/_vercel/`.

## Conventions

- Comments explain **why**, often at length, and frequently record a trade-off or a thing that was
  tried and failed. Match that; don't strip them.
- `@/*` → `src/*`. Strict TypeScript.
- Brand colour is `#c5eb02` on near-black (`#101314` panels).
- **Widths: every section's content goes in `site-container`** (defined in `globals.css`:
  `max-w-7xl`, side padding 1.25/1.5/2rem). Never put `px-*` on a `<section>` that wraps one —
  side padding lives only in the container, and doubling it is what made edges drift. Long-form
  text inside uses `site-prose` (56rem, left-aligned, not centred, so it shares the grid's left
  edge). Centred compositions (hero intro copy, the finance calculator) may keep their own
  `max-w-* mx-auto` inside the container.
  **Exempt, by the owner's explicit decision — do not "fix" these:** every hero (homepage,
  `PageQuoteHero`, and the about/contact/blog/finance/article title heroes keep their original
  `px-5 sm:px-15` / `max-w-*` widths) — except the **single blog post** hero, which the owner asked (2026-09-30) to
  centre in `site-container` so it lines up with the image + contents row below it and the testimonials marquee (full-bleed).
- **Type and button scale (2026-10-23, owner: align every page).** Page H1
  `text-[2rem] md:text-[3.5rem] leading-[1.15]`; section H2 `text-[1.625rem] md:text-[2.5rem]
  leading-[1.2]`; a heading inside a card/panel `text-[1.375rem] md:text-[1.75rem]`. Standalone
  action buttons/links are **pills** (`rounded-full`); buttons *inside a form* stay `rounded-xl`
  to match the inputs. Exempt: the two quote heroes' H1 and the `/lp/*` pages' own type.
  Privacy/Terms use `components/site/LegalPage.tsx` (dark, blog-style title hero); the privacy
  cookie section is built from the live Meta/GA/Clarity/Google Ads settings, so it can't
  describe a category the banner doesn't offer.
- **Never `overflow-x: hidden` on an ancestor of page content** — use `overflow-x: clip`.
  `hidden` makes the element a scroll container, which silently disables every `position: sticky`
  inside it. That is what had broken both the sticky header and the Process section's pinned
  heading (fixed 2026-09-19 in `globals.css` and `layout.tsx`).
- Admin rich text is sanitized **on write** (`lib/richText.ts`), never at render.
- **Nothing tracks `/admin`.** The panel shares an origin and the root layout with the public
  site, so it was getting PageViews, Contact clicks and Clarity *session recordings* of the CMS.
  Guarded in three places: `track()` returns early via `isAdminPath()` (`lib/analytics.ts`),
  `AnalyticsProvider` skips the page view and the click listener, and `TrackingScripts` loads
  neither GA, Clarity nor the panel's consent-gated snippets. Keep any new tracker behind the
  same check. Note the root layout can't do this server-side: reading the path there would make
  all 145 static pages dynamic.
- Shared option lists (`lib/quoteForm.ts`, `lib/reviewSources.ts`) exist so the public form and the
  admin form can't drift apart. Add values there, not inline.
- `lib/routes.ts` is the single enumeration of generated routes; the SEO editor and sitemap read it.
- E2E tests never touch the outside world — Meta/Google/Clarity/Cloudinary are blocked or faked in
  `tests/e2e/fixtures.ts`. Keep it that way.

## Current state (2026-09-18)

- Unit tests: **234 passing** across 25 files (2026-11-02).
- E2E: 4 known failures recorded in `test-results/` —
  1. `/images/brands/swip.png` 404s on `/about` and in the media library. The file isn't in
     `public/images/brands/`; the reference lives in the **`brands` pageContent block in Mongo**,
     not in the repo, so fix it in the admin panel (or re-add the asset), not in code.
  2. The hero heading wraps past 2 lines on desktop and mobile. **Cause is content, not layout**:
     the `home-hero` block's `headingLine2` was edited to ~60 characters ("Renewable Energy
     Installers across the West Midlands & Wales"); the hero is designed for two short lines.
     Fix by shortening it in Page Content → Home Hero, not by shrinking the font.
- `docs/client-brief.md`, `docs/site1-content-map.md` and `docs/site1-qa-checklist.md` are empty
  placeholders. `README.md` was rewritten on 2026-09-19 and is current.
- 2026-09-19: `pnpm seed:service-seo-content --write` **was run** at the owner's instruction —
  11 problem sections, 11 service FAQ sets, 66 location + service FAQ sets, and the homepage FAQ
  (published). FAQs were verified live after a cache refresh. Problem sections are in the database
  but only render once this session's code changes are **deployed** — the live build predates
  `ProblemSection`. Re-running the seed is safe: it skips anything already filled.
- 2026-09-28: `pnpm seed:combo-body --write` **was run** — all 66 location + service pages now
  have their own body (area housing, survey, England/Wales rules, links to related services in
  the same area). Verified live after a refresh. Editable per page in the panel.
- Only 4 of 11 services have a project (solar, heat pumps, external wall insulation, full home
  renovation); the other 7 show no case study until one is picked in the panel.
- 2026-09-19: 301 added in the redirects table, `/services/complete-heating-system-upgrades` →
  `/services/heating-system-upgrades` (the old URL was derived from the service *title*, which
  differs from its slug). Verified live.
- Headless Chromium against `pnpm dev` gets stuck in a hot-reload loop (every page, "[Fast
  Refresh] rebuilding" → reload, ~1/s). To drive the admin by script, use
  `javaScriptEnabled: false` — the server-action forms post natively — or a prod build.
- Playwright's bundled browser isn't installed on the dev machine; run e2e with
  `PW_CHROMIUM_PATH=/usr/bin/chromium-browser pnpm test:e2e`. On 2026-09-19 `site.spec` +
  `pages.spec` gave 227 passed / 2 failed (both the hero heading above). `links`, `admin`,
  `hero-form`, `consent`, `tracking` and `api` specs were not re-run after the site-container and
  PageQuoteHero changes; `hero-form.spec.ts` covers only the homepage form instance.

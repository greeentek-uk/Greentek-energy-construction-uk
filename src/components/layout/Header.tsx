import { getCurrentSiteConfig } from "@/lib/cms";
import HeaderClient, { type HeaderNav } from "./HeaderClient";

export default async function Header() {
  const siteConfig = await getCurrentSiteConfig();
  // Only what the menus show. HeaderClient is a client component, so every
  // prop is serialised into the page; passing the whole siteConfig put every
  // service, location and project record (bodies, FAQs, pricing) into every
  // page's HTML: 148 KB each, the bulk of Vercel's ISR and origin traffic
  // (measured 2026-12-02).
  const nav: HeaderNav = {
    navLinks: siteConfig.navLinks,
    services: siteConfig.services.map(({ slug, title }) => ({ slug, title })),
    projects: siteConfig.projects.slice(0, 5).map(({ slug, title }) => ({ slug, title })),
    locations: siteConfig.locations.map(({ slug, name }) => ({ slug, name })),
  };
  return <HeaderClient siteConfig={nav} />;
}

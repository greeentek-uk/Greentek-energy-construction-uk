import { describe, expect, it } from "vitest";
import nextConfig from "../../next.config";
import { SLIDER_WIDTHS } from "@/components/sections/ProjectsClient";

// On Vercel, /_next/image answers 400 for any `w` not in deviceSizes or
// imageSizes, so a hand-built srcSet with another width shows a broken image
// in production only (locally the loader serves the raw file).
describe("image widths", () => {
  const allowed = [...(nextConfig.images?.deviceSizes ?? []), ...(nextConfig.images?.imageSizes ?? [])];

  it("the projects slider only asks for widths Vercel will serve", () => {
    for (const w of SLIDER_WIDTHS) expect(allowed, `width ${w}`).toContain(w);
  });

  it("includes 1440, so a 1440px screen isn't sent the 1920px copy", () => {
    expect(nextConfig.images?.deviceSizes).toContain(1440);
  });
});

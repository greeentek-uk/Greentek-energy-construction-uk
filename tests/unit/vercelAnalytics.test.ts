import { describe, expect, it } from "vitest";
import { beforeSend } from "@/components/site/VercelAnalytics";

const view = (url: string) => beforeSend({ type: "pageview", url });

describe("Vercel Analytics beforeSend", () => {
  it("drops every admin page view", () => {
    expect(view("https://www.greentekenergy.co.uk/admin")).toBeNull();
    expect(view("https://www.greentekenergy.co.uk/admin/services/solar")).toBeNull();
  });

  it("keeps public pages, including ones that merely start with 'admin'", () => {
    expect(view("https://www.greentekenergy.co.uk/administration-tips")?.url).toBe(
      "https://www.greentekenergy.co.uk/administration-tips",
    );
  });

  it("keeps utm_* and drops click ids and other query params", () => {
    expect(
      view("https://www.greentekenergy.co.uk/lp/solar-panels?gclid=abc&utm_source=google&fbclid=x&utm_campaign=solar")?.url,
    ).toBe("https://www.greentekenergy.co.uk/lp/solar-panels?utm_source=google&utm_campaign=solar");
  });
});

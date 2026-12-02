import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    rules: {
      // `const { _id, ...rest } = doc` drops a field on purpose; `_name` marks an
      // argument a signature requires but the body doesn't need.
      "@typescript-eslint/no-unused-vars": [
        "warn",
        { ignoreRestSiblings: true, argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
    },
  },
  {
    // The panel's pages are rendered on demand, so next/link's viewport
    // prefetch re-rendered the whole sidebar on every page load (see AdminLink).
    files: ["src/app/admin/**"],
    ignores: ["src/app/admin/_components/AdminLink.tsx"],
    rules: {
      "no-restricted-imports": [
        "error",
        { paths: [{ name: "next/link", message: "Use @/app/admin/_components/AdminLink (prefetch off) in the panel." }] },
      ],
    },
  },
  {
    // Public pages: @/components/ui/Link prefetches on hover, not on scroll.
    files: ["src/components/**", "src/app/**"],
    ignores: ["src/app/admin/**", "src/components/ui/Link.tsx"],
    rules: {
      "no-restricted-imports": [
        "error",
        { paths: [{ name: "next/link", message: "Use @/components/ui/Link (prefetches on hover, not on scroll)." }] },
      ],
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    "playwright-report/**",
    "test-results/**",
  ]),
]);

export default eslintConfig;

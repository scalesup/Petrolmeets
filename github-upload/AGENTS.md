# Working on the PetrolMeets site

## Web best practices: Modern Web Guidance
Before writing or changing any HTML, CSS or client-side JavaScript, look up the current best practice with
Google Chrome's Modern Web Guidance (https://github.com/GoogleChrome/modern-web-guidance):

    npx -y modern-web-guidance@latest search "<2-5 word capability, e.g. light dismiss dialog>"
    npx -y modern-web-guidance@latest retrieve "<id>"

For a broad audit of the built site: `npx -y modern-web-guidance@latest legacy-scan deploy --json`
(checks ~20% of the guides; verify each finding against its keepWhen/dropWhen rubric).

**Browser support:** Baseline "widely available" features are fine without fallbacks; anything newer needs the
fallback the guide recommends.

## How pages ship
- Pages in `deploy/` are exported from the design project as self-unpacking bundles. Don't hand-edit them;
  re-export instead.
- `site-build/build.mjs` runs on every Netlify deploy (and hourly). It writes the static /meets/ and /news/ pages,
  then `site-build/unbundle.mjs` unpacks every bundle into a real HTML page plus shared, content-hashed files in
  `/_b/` (cached for a year), and applies site-wide fixes (lang, titles, contrast, favicon).
- Brand rules: see BRAND.md.

# AGENTS.md

This file provides guidance to coding agents when working with code in this repository.

## Project

**Web Performance** is a Manifest V3 extension for Chrome and Brave: it runs Lighthouse inside the extension to audit a
page on mobile or desktop, and adds two categories of its own, GEO and WCAG 2.2. Vite + TypeScript + Tailwind CSS 4, no
framework. All visible content is in Spanish.

## Commands

pnpm is the package manager (`pnpm-lock.yaml` is committed; npm/bun also work).

- `pnpm dev` — serves the popup as a normal page at localhost:5173 (layout only, there is no `chrome` API there)
- `pnpm build` — type-check + unpacked extension in `./dist` (load it from `chrome://extensions`)
- `pnpm lint` — Oxlint
- `pnpm format` / `pnpm format:check` — Prettier
- `pnpm test` — Vitest, node environment by default; DOM tests opt into jsdom with `// @vitest-environment jsdom`
- `pnpm smoke` — audits a long page with `./dist` in a real Chrome (`CHROME_PATH` for another browser). Build first

CI: `.github/workflows/ci.yml` runs lint, format check, tests, build and the smoke test on PRs and `main`. Actions are pinned to a SHA.
No Dependabot: dependencies are updated by hand. `pnpm-workspace.yaml` sets `minimumReleaseAge: 1440` (no package
published less than a day ago).

Release: bump `version` in `public/manifest.json` (its only home, `package.json` has none), then push the tag
`v<version>`. `.github/workflows/release.yml` checks that both match and publishes the zip.

## Architecture

The popup sends an `AuditRequest` to the service worker (`background.ts`), which opens `report.html` in a background tab
and runs Lighthouse on the audited one. Progress and result go through `chrome.storage.session`; the report page only
reads them. The report tab comes to the front at the end, because Chrome does not paint hidden pages and there would be
no metrics.

### Lighthouse in a service worker

- **`background.js` is built apart** (`vite build --mode background`), as a single file. `vite/lighthouse.ts` replaces
  the Node modules, turns the dynamic imports into static ones and keeps only the Spanish texts. Its patches throw if
  the Lighthouse source changes: check them, and the audits on real pages, when updating it.
- **Do not mangle, compress or keep names** in that bundle: Lighthouse sends functions to the page as text.
- **`transport.ts`** is the `ExtensionTransport` of Puppeteer (experimental) plus what `chrome.debugger` lacks. Extensions
  cannot use some domains (`Browser`, `Profiler`, `ServiceWorker`…), so `NOT_AVAILABLE` in `lighthouse.ts` skips the
  audits that need them.
- **`trace.ts`**: extensions only get trace events of the page's process. The browser ones that Lighthouse needs
  (navigation start and screenshots) are rebuilt from `navigationStart` and a screencast.
- **Blank page**: before the audit, `openBlankPage` opens an empty page of the same origin instead of `about:blank`. With
  `about:blank` the page loads in a new process, and on slow computers the trace misses the start and has no metrics.
- **Do not set `disableStorageReset`**: it also keeps the HTTP cache, and scores go up. The default already keeps
  cookies, `localStorage` and IndexedDB, so sessions survive.

### Own categories

`geo.ts` and `wcag.ts` export Lighthouse configs (gatherer + audits + category) that `lighthouse.ts` merges.

- **WCAG**: one audit per criterion, matched to axe rules by tag (`wcag143` is 1.4.3). It fails on violations; anything
  axe cannot decide, or has no rule for, is manual. Never claim conformance. The Spanish names are our own translation. It has no gatherer: `vite/lighthouse.ts` adds its rules to the axe run of Lighthouse, so that axe only runs once.
- **GEO**: only blocking search crawlers fails; training crawlers are informative. Check the names of the crawlers in the
  documentation of each company before changing them.
- **Functions for the page** (`readPage`) run there in an isolated world: they only see their arguments and their `deps`.

### Report

- Rendered with Lighthouse's own renderer. Its `<style>` elements become `adoptedStyleSheets`, because the CSP blocks
  inline styles. `report.css` maps its variables to our tokens.
- The result is stored as a JSON string: `chrome.storage` sorts the keys of objects, and with them the categories.
- **PDF**: `pdf.ts` attaches the debugger to the report tab and calls `Page.printToPDF`, in light mode and with every
  problem open. `@media print` in `report.css` leaves out what passes, and the thumbnails of the elements:
  each one draws the whole page screenshot, and printing never ended on long pages. Check changes with one on desktop.
- **Manual review**: `review.ts` adds the controls to the rendered report. It is the only data on disk
  (`chrome.storage.local`, one key for each origin and path) and never changes the score.
- **Compare**: `compare.ts` reads a JSON export chosen by the user. It is untrusted: `parsePrevious` copies only the
  fields it needs, and they are shown as text.
- **Private data**: every export goes through `redact.ts` unless the user unticks the checkbox. It is on again in each
  report. When adding an audit with free text of the page, add it to `FREE_TEXT`.
- **Page data is untrusted**: `markdown.ts` writes it as code, and the renderer never uses it as markup.

### Rest

- **Messages**: `background.ts` only accepts its own extension and requests that pass `isAuditRequest`.
- **Permissions**: `src/manifest.test.ts` enforces the list.
- **CSP**: `public/manifest.json` only allows the extension's own files, plus `data:` images for the screenshots. No
  inline scripts or styles and no remote code.
- **Licenses**: the build writes those of the bundled packages in `dist/licenses`.
- **Tests** mock `chrome` and Lighthouse; `e2e/smoke.ts` covers what only fails in a browser. Keep it to one audit. After touching the engine, audit real pages by hand in Chrome and Brave.
- **Icons**: PNG only, black rounded square with a white border like the other extensions. Chrome does not accept SVG or
  WebP.
- **Design tokens**: same system as `web-font-color`, in `src/style.css`. Light/dark follows `prefers-color-scheme`. Use
  the tokens, not hardcoded colors.

## Conventions

- Conventional Commits, in English, lowercase, no body.
- Features go in a `feat/<slug>` branch with a pull request; everything else goes straight to `main`.
- Code, comments and docs in English.

# Web Performance

Chrome and Brave extension that audits any page with Lighthouse, on mobile and desktop: performance, accessibility, best practices, SEO, GEO and WCAG 2.2.

- **Manifest V3** — Lighthouse runs inside the extension: it works on `localhost` and behind a login, and the report stays in the browser.
- **Lighthouse 13** + **Puppeteer** — audits through `chrome.debugger`; **axe-core** for the WCAG criteria.
- **Vite** + **TypeScript** — build, no framework.
- **Tailwind CSS 4** — design tokens, light/dark mode following the system.
- **Fontsource** — self-hosted fonts.
- **Vitest** — unit tests; **Oxlint** + **Prettier** — linting and formatting.
- **pnpm** — package manager.

![cover](./public/cover.webp)

## Features

- **Lighthouse** — performance, accessibility, best practices and SEO, with its own scores and advice, in Spanish.
- **GEO** — whether AI search engines and agents can read, understand and use the page: `robots.txt` rules for their crawlers, text that needs JavaScript, structured data, `llms.txt`, accessibility tree and WebMCP.
- **WCAG 2.2** — the 55 criteria of levels A and AA, one by one: what fails and where, and what a person has to check.
- **Manual review** — a result and notes for each criterion that needs a person. They are kept for each page between audits, and go into every export as you wrote them.
- **Export** — the problems as a PDF to share or as Markdown for an issue or an AI assistant, and the full result as JSON.
- **Compare** — choose the JSON of a previous audit to see how scores and metrics changed, what is fixed and what is new. It goes into every export, and the file never leaves your computer.
- **Private data** — by default, the downloads leave out the screenshots, the text of the page and the parameters of the URLs. Hosts and paths stay: check them before sharing a report. One checkbox exports everything.

> [!IMPORTANT]
> An automatic audit cannot prove WCAG conformance: most criteria need a person. W3C has no Spanish translation of WCAG 2.2, so the names of the criteria are our own.

> [!NOTE]
> The page reloads and has to stay visible until the audit ends. Chrome shows a bar while an extension uses the debugger; cancelling it stops the audit. The performance score depends on your computer and on your other extensions. Extensions cannot use some parts of the debugger, so the unused JavaScript, treemap and back/forward cache audits are missing; none of them counts for the score.

## Permissions

| Permission  | Why                                                                                                                       |
| :---------- | :------------------------------------------------------------------------------------------------------------------------ |
| `activeTab` | Know the address of the page where you open the popup                                                                     |
| `debugger`  | Load and measure that page, and save the report as PDF. Chrome warns that it can read any page; it is used only on demand |
| `storage`   | Keep up to 5 reports, fewer if they are large, until the browser closes, and your manual reviews until you clear them     |

## Installation

1. Download `web-performance-vX.Y.Z.zip` from the [latest release](https://github.com/hectorolisan/web-performance/releases/latest) and unzip it.
2. Open `chrome://extensions` (or `brave://extensions`) and enable **Developer mode**.
3. Click **Load unpacked** and select the unzipped folder.

## Project Structure

```
/
├── .github/workflows/
│   ├── ci.yml              # Lint, format, test, build and smoke test
│   └── release.yml         # Zip + GitHub release on v* tags
├── public/
│   ├── cover.webp
│   ├── icons/              # Extension icons (PNG only)
│   └── manifest.json       # Extension manifest, holds the version
├── src/                    # Modules with logic have their *.test.ts next to them
│   ├── audit.ts            # Options, validation and storage of the reports
│   ├── background.ts       # Service worker: runs one audit at a time
│   ├── compare.ts          # Changes since a previous report
│   ├── dom.ts              # Typed access to elements
│   ├── geo.ts              # GEO category
│   ├── lighthouse.ts       # Lighthouse options and progress
│   ├── main.ts             # Popup entry
│   ├── markdown.ts         # Markdown export
│   ├── node.ts             # Node globals that Lighthouse expects
│   ├── pdf.ts              # PDF export
│   ├── popup.ts            # Popup
│   ├── redact.ts           # Private data out of the exports
│   ├── report-main.ts      # Report entry
│   ├── report.css          # Lighthouse report with our tokens
│   ├── report.ts           # Progress, report and downloads
│   ├── review.ts           # Manual review of the WCAG criteria
│   ├── style.css           # Tailwind + design tokens
│   ├── trace.ts            # Trace events that extensions do not get
│   ├── transport.ts        # Puppeteer over chrome.debugger
│   └── wcag.ts             # WCAG 2.2 category
├── e2e/smoke.ts            # Smoke test of the built extension
├── vite/lighthouse.ts      # Plugin that bundles Lighthouse for a service worker
├── index.html              # Popup markup and credits
├── report.html             # Report markup and credits
├── AGENTS.md
├── LICENSE
├── package.json
└── vite.config.ts
```

## Available Scripts

| Command             | Action                                                    |
| :------------------ | :-------------------------------------------------------- |
| `pnpm install`      | Install all dependencies                                  |
| `pnpm dev`          | Serve the popup as a page at `localhost:5173`             |
| `pnpm build`        | Type-check and build the unpacked extension into `./dist` |
| `pnpm lint`         | Run Oxlint                                                |
| `pnpm format`       | Format with Prettier                                      |
| `pnpm format:check` | Check formatting                                          |
| `pnpm test`         | Run Vitest                                                |
| `pnpm smoke`        | Audit a page with `./dist` in Chrome (or `CHROME_PATH`)   |

> You can also use `npm` or `bun` if you prefer.

## License

MIT. The extension includes [Lighthouse](https://github.com/GoogleChrome/lighthouse) (Apache-2.0), [axe-core](https://github.com/dequelabs/axe-core) (MPL-2.0) and other packages; their licenses are in the `licenses` folder of the build.

---

Developed by Héctor Olivares Sánchez.
Inspired by [Lighthouse](https://chromewebstore.google.com/detail/lighthouse/blipmdconlkpinefehnmjammfjpmpbjk).

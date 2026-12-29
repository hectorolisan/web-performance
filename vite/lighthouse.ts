import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, relative } from "node:path/posix";
import type { Plugin } from "vite";

const posix = (path: string) => path.replaceAll("\\", "/");
const require = createRequire(import.meta.url);
const ROOT = dirname(posix(require.resolve("lighthouse/package.json")));
// lighthouse's own dependencies are only resolvable from its folder
const requireFromLighthouse = createRequire(`${ROOT}/package.json`);

const AUDITS = ["", "/dobetterweb", "/metrics", "/seo", "/seo/manual", "/accessibility", "/accessibility/manual"]
  .concat(["/byte-efficiency", "/manual", "/insights", "/agentic"])
  .map((folder) => `core/audits${folder}`);
const GATHERERS = ["", "/seo", "/dobetterweb", "/agentic"].map((folder) => `core/gather/gatherers${folder}`);

/** Folders and files that Lighthouse reads from disk when it starts. */
const FOLDERS = Object.fromEntries(
  [...AUDITS, ...GATHERERS, "shared/localization/locales"].map((folder) => [
    `/lh/${folder}`,
    readdirSync(join(ROOT, folder)).toSorted(),
  ]),
);
const inlineFile = (id: string) => readFileSync(requireFromLighthouse.resolve(id), "utf8");
const FILES = {
  "/lh/package.json": JSON.stringify({ version: (require("lighthouse/package.json") as { version: string }).version }),
  "axe-core/axe.min.js": inlineFile("axe-core/axe.min.js"),
  // its license has to go with it, and Vite only collects the ones of imported modules
  "js-library-detector/library/libraries.js":
    `/*!\n${inlineFile("js-library-detector/LICENSE")}\n*/\n` + inlineFile("js-library-detector/library/libraries.js"),
};

/** Browser versions of the Node modules it imports. The empty ones are never used here. */
const SHIMS: Record<string, string> = {
  fs: `
    const read = (entries, path) => {
      const key = path.replace(/\\/$/, "");
      if (!Object.hasOwn(entries, key)) throw new Error("File not in the bundle: " + key);
      return entries[key];
    };
    export const readdirSync = (path) => read(${JSON.stringify(FOLDERS)}, path);
    export const readFileSync = (path) => read(${JSON.stringify(FILES)}, path);
    export default { readdirSync, readFileSync };`,
  module: `export const createRequire = () => ({ resolve: (id) => id });`,
  url: `export const fileURLToPath = (url) => url; export default { fileURLToPath, URL };`,
  process: `export default globalThis.process;`,
  stream: `export default {};`,
  zlib: `export const createGzip = undefined, gunzipSync = undefined;`,
  "puppeteer-core": `export default {};`,
  "@puppeteer/browsers": `export const detectBrowserPlatform = undefined, resolveDefaultUserDataDir = undefined, Browser = undefined;`,
};
const PACKAGES: Record<string, string> = { events: "events/", path: "path-browserify" };

const NODE_ONLY = /\/puppeteer\/node\/(NodeWebSocketTransport|LaunchOptions|ScreenRecorder)\.js$/;

const STUBS: Record<string, string> = {
  // the report has its own renderer
  "report/generator/report-assets.js": `export const reportAssets = {};`,
  "report/generator/flow-report-assets.js": `export const flowReportAssets = {};`,
  // no telemetry
  "core/lib/sentry-reporter.js": `
    export const initializeSentry = async () => {};
    const none = () => {};
    export const Sentry = { init: none, captureMessage: none, captureBreadcrumb: none, getContext: none, captureException: none };`,
  "shared/localization/locales.js": `import es from "./locales/es.json"; export const locales = { es };`,
};

function replaceOnce(code: string, search: string, value: string) {
  if (code.split(search).length !== 2) throw new Error(`Lighthouse has changed, not found once: ${search}`);
  return code.replace(search, () => value);
}

const PATCHES: Record<string, (code: string) => string> = {
  // audits and gatherers are loaded by name
  "core/config/config-helpers.js": (code) => {
    const modules = [...AUDITS, ...GATHERERS].flatMap((folder) =>
      FOLDERS[`/lh/${folder}`]!.filter((file) => file.endsWith(".js")).map((file) => {
        const path = `${folder.replace("core", "..")}/${file}`;
        return `["${path.slice(0, -3)}", import("${path}")]`;
      }),
    );
    return replaceOnce(code, "/* BUILD_REPLACE_BUNDLED_MODULES */", `[${modules.join()}]`);
  },
  // One run of axe for Accessibility and WCAG. What Lighthouse reads stays the same: "doubts" and the tags are for wcag.ts
  "core/gather/gatherers/accessibility.js": (code) =>
    [
      ["'wcag2aa',", "'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa',"],
      ["resultTypes: ['violations', 'inapplicable'],", "resultTypes: ['violations', 'inapplicable', 'incomplete'],"],
      [
        "incomplete: axeResults.incomplete.map(createAxeRuleResultArtifact),",
        `incomplete: axeResults.incomplete.map((rule) => createAxeRuleResultArtifact({ ...rule, nodes: rule.nodes.slice(0, 1) })),
        doubts: axeResults.incomplete.map((rule) => createAxeRuleResultArtifact({ ...rule, nodes: rule.nodes.slice(0, 30) })),`,
      ],
      [
        "passes: axeResults.passes.map(result => ({id: result.id})),",
        "passes: axeResults.passes.map(result => ({id: result.id, tags: result.tags})),",
      ],
      // rules without an audit in Lighthouse
      ...["area-alt", "aria-braille-equivalent", "aria-tab-name", "blink", "frame-focusable-content", "marquee"]
        .concat(["nested-interactive", "no-autoplay-audio", "role-img-alt", "scrollable-region-focusable"])
        .concat(["server-side-image-map", "summary-name"])
        .map((rule) => [`'${rule}': {enabled: false},`, ""]),
    ].reduce((result, [search, value]) => replaceOnce(result, search!, value!), code),
  // the bundler renames these functions, and Lighthouse needs the original name to use them inside the page
  "core/lib/page-functions.js": (code) => `${code}
    for (const [value, fn] of Object.entries(pageFunctions)) {
      if (typeof fn === "function") Object.defineProperty(fn, "name", { value });
    }`,
};

/** Bundles Lighthouse, made for Node, to run inside the extension. */
export function lighthouse(): Plugin {
  return {
    name: "lighthouse",
    enforce: "pre",
    resolveId(id, importer) {
      const name = id.replace(/^node:/, "");
      if (Object.hasOwn(SHIMS, name)) return `\0shim:${name}`;
      if (Object.hasOwn(PACKAGES, name)) return this.resolve(PACKAGES[name]!, import.meta.filename, { skipSelf: true });
      return importer ? undefined : null;
    },
    load(id) {
      if (id.startsWith("\0shim:")) return SHIMS[id.slice("\0shim:".length)];
      const path = posix(id);
      if (NODE_ONLY.test(path)) {
        return `export const NodeWebSocketTransport = undefined, convertPuppeteerChannelToBrowsersChannel = undefined, ScreenRecorder = undefined;`;
      }
      return STUBS[relative(ROOT, path)];
    },
    transform(code, id) {
      const path = relative(ROOT, posix(id));
      if (!/^(core|shared|report|third-party)\/.*\.js$/.test(path)) return;
      const location = `/lh/${path}`;
      const result = code
        .replaceAll("import.meta.dirname", JSON.stringify(dirname(location)))
        .replaceAll(/import\.meta\.(filename|url)/g, JSON.stringify(location))
        .replaceAll("import.meta.main", "false");
      return { code: PATCHES[path]?.(result) ?? result, map: null };
    },
  };
}

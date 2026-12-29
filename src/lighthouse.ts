import "./node";
import type { Flags, Result } from "lighthouse";
import { screenEmulationMetrics, throttling, userAgents } from "lighthouse/core/config/constants.js";
import { navigation } from "lighthouse/core/index.js";
import log from "lighthouse/core/lib/lighthouse-logger.js";
import { connect } from "puppeteer-core/lib/puppeteer/puppeteer-core-browser.js";
import type { AuditRequest } from "./audit";
import { geoConfig } from "./geo";
import { connectTab } from "./transport";
import { wcagConfig } from "./wcag";

const DESKTOP: Flags = {
  formFactor: "desktop",
  screenEmulation: screenEmulationMetrics.desktop,
  throttling: throttling.desktopDense4G,
  emulatedUserAgent: userAgents.desktop,
};

/** They need parts of the browser that chrome.debugger does not reach. None of them counts for the score. */
const NOT_AVAILABLE = ["bf-cache", "script-treemap-data", "unused-javascript"];

const CONFIG = {
  extends: "lighthouse:default",
  artifacts: [...geoConfig.artifacts, ...wcagConfig.artifacts],
  audits: [...geoConfig.audits, ...wcagConfig.audits],
  groups: { ...geoConfig.groups, ...wcagConfig.groups },
  categories: { ...geoConfig.categories, ...wcagConfig.categories },
};

/** Start of the messages of Lighthouse that open each phase. */
const STEPS = [
  ["Benchmarking machine", "Midiendo la velocidad de este equipo…"],
  ["Navigating to http", "Cargando la página…"],
  ["Getting artifact", "Revisando la página…"],
  ["Analyzing and running audits", "Calculando los resultados…"],
] as const;

export async function runLighthouse(
  { tabId, url, device, categories }: AuditRequest,
  onStep: (step: string) => void,
): Promise<Result> {
  const { transport, detached } = await connectTab(tabId);
  let current = "";
  const onStatus = ([, message]: string[]) => {
    const step = STEPS.find(([start]) => message?.startsWith(start))?.[1];
    if (!step || step === current) return;
    current = step;
    onStep(step);
  };
  log.events.addListener("status", onStatus);
  const browser = await connect({ transport, defaultViewport: null });
  try {
    // same class, but the two builds of Puppeteer declare it apart
    const [page] = (await browser.pages()) as unknown as Parameters<typeof navigation>[0][];
    const flags: Flags = {
      locale: "es",
      logLevel: "info",
      channel: "web-performance",
      onlyCategories: categories,
      skipAudits: NOT_AVAILABLE,
      ...(device === "desktop" && DESKTOP),
    };
    const result = await Promise.race([navigation(page, url, { config: CONFIG, flags }), detached]);
    if (!result) throw new Error("Lighthouse gave no result");
    return result.lhr;
  } finally {
    log.events.removeListener("status", onStatus);
    await browser.disconnect();
  }
}

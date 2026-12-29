import { initializeConfig } from "lighthouse/core/config/config.js";
import { expect, it } from "vitest";
import { checkInitialText, checkSearchBots, checkStructuredData, geoConfig, listTrainingBots } from "./geo";

type GeoArtifacts = Parameters<typeof checkSearchBots>[0];

const page = (changes: { robots?: string; status?: number; html?: string; geo?: Partial<GeoArtifacts["Geo"]> }) =>
  ({
    URL: { finalDisplayedUrl: "https://a.dev/blog/post" },
    RobotsTxt: { status: changes.status ?? 200, content: changes.robots ?? "" },
    MainDocumentContent: changes.html ?? "",
    Geo: { text: "", jsonLd: [], otherData: 0, ...changes.geo },
  }) as unknown as GeoArtifacts;

it("fails only when an AI search bot is blocked", () => {
  const blocked = checkSearchBots(page({ robots: "User-agent: PerplexityBot\nDisallow: /blog/" }));
  expect(blocked).toMatchObject({ score: 0, details: { items: [{ bot: "PerplexityBot" }] } });
  expect(checkSearchBots(page({ robots: "User-agent: GPTBot\nDisallow: /" })).score).toBe(1);
  expect(checkSearchBots(page({ status: 404, robots: "User-agent: *\nDisallow: /" })).score).toBe(1);
  expect(checkSearchBots(page({ status: 503 })).notApplicable).toBe(true);
});

it("lists the access of the training bots without judging it", () => {
  const { details } = listTrainingBots(page({ robots: "User-agent: GPTBot\nDisallow: /" }));
  expect(details).toMatchObject({ items: [{ bot: "GPTBot", access: "Bloqueado" }, { access: "Permitido" }, {}, {}] });
});

it("finds text that needs JavaScript", () => {
  const geo = { text: "Hola canción del mar" };
  expect(checkInitialText(page({ geo, html: "<h1>Hola</h1><p>canción del <b>mar</b></p>" })).score).toBe(1);
  const rendered = checkInitialText(page({ geo, html: "<p>Hola</p><script>\nrender('canción del mar')\n</script>" }));
  expect(rendered).toEqual({ score: 0, displayValue: "25 % del texto" });
  expect(checkInitialText(page({})).notApplicable).toBe(true);
});

it("reads hostile HTML in linear time", () => {
  for (const html of ["<script", "<!--", "<", "</script", "<script></script "]) {
    const start = performance.now();
    checkInitialText(page({ geo: { text: "Hola" }, html: html.repeat(200_000) }));
    expect(performance.now() - start, html).toBeLessThan(1_000);
  }
});

it("checks the format of the structured data", () => {
  const check = (...jsonLd: string[]) => checkStructuredData(page({ geo: { jsonLd } }));
  expect(check('{"@graph":[{"@type":"Person"},{"@type":["Article","NewsArticle"]}]}')).toMatchObject({
    score: 1,
    details: { items: [{ result: "Person, Article, NewsArticle" }] },
  });
  expect(check('{"@type":"Person"}', "{oops}").score).toBe(0);
  expect(check("null")).toMatchObject({ score: 0, details: { items: [{ result: "Falta @type" }] } });
  expect(check().explanation).toContain("no tiene");
  expect(checkStructuredData(page({ geo: { otherData: 1 } })).score).toBe(1);
});

it("is a valid Lighthouse configuration", async () => {
  const config = { extends: "lighthouse:default", ...geoConfig };
  const { resolvedConfig } = await initializeConfig("navigation", config, { onlyCategories: ["geo"] });
  expect(resolvedConfig.audits).toHaveLength(geoConfig.categories.geo.auditRefs.length);
});

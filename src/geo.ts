import type { Artifacts, Config } from "lighthouse";
import { Audit } from "lighthouse/core/audits/audit.js";
import BaseGatherer from "lighthouse/core/gather/base-gatherer.js";
import type AuditTypes from "lighthouse/types/audit.js";
import type GathererTypes from "lighthouse/types/gatherer.js";
import robotsParser from "robots-parser";

/** Crawlers that let an assistant find and cite the page, from the documentation of each company. */
const SEARCH_BOTS = {
  "OAI-SearchBot": "ChatGPT",
  "Claude-SearchBot": "Claude",
  PerplexityBot: "Perplexity",
  Googlebot: "Google, AI Overviews y AI Mode",
};

/** Crawlers and robots.txt tokens about training. Blocking them does not remove the page from the answers above. */
const TRAINING_BOTS = {
  GPTBot: "OpenAI",
  ClaudeBot: "Anthropic",
  "Google-Extended": "Gemini, también para consultar la página al responder",
  "Applebot-Extended": "Apple",
};

/** Part of the words that has to be in the HTML. shortcut: our own limit, change it if a standard appears */
const MIN_INITIAL_TEXT = 0.8;

export interface GeoArtifact {
  /** what a person reads once the page has loaded */
  text: string;
  jsonLd: string[];
  /** microdata and RDFa */
  otherData: number;
}

type GeoArtifacts = Pick<Artifacts, "RobotsTxt" | "URL" | "MainDocumentContent"> & { Geo: GeoArtifact };

/** Runs inside the page. */
const readPage = (): GeoArtifact => ({
  text: document.body?.innerText ?? "",
  jsonLd: [...document.querySelectorAll('script[type="application/ld+json" i]')].map(
    ({ textContent }) => textContent ?? "",
  ),
  otherData: document.querySelectorAll("[itemscope], [typeof]").length,
});

class GeoGatherer extends BaseGatherer {
  override meta: GathererTypes.GathererMeta = { supportedModes: ["navigation"] };

  override getArtifact({ driver }: GathererTypes.Context) {
    const artifact = driver.executionContext.evaluate(readPage, { args: [], useIsolation: true });
    // Lighthouse only has types for its own artifacts
    return artifact as Promise<never>;
  }
}

/** Whether each bot can read the page, or nothing if the site gave no clear answer. */
function readRobots(
  bots: Record<string, string>,
  { RobotsTxt: { status, content }, URL: { finalDisplayedUrl } }: GeoArtifacts,
) {
  if (!status || status >= 500) return;
  const robots = robotsParser(new URL("/robots.txt", finalDisplayedUrl).href, status < 400 ? (content ?? "") : "");
  return Object.entries(bots).map(([bot, use]) => ({
    bot,
    use,
    allowed: !robots.isDisallowed(finalDisplayedUrl, bot),
  }));
}

const BOT_HEADINGS: AuditTypes.Details.TableColumnHeading[] = [
  { key: "bot", valueType: "code", label: "Rastreador" },
  { key: "use", valueType: "text", label: "Se usa en" },
];

export function checkSearchBots(artifacts: GeoArtifacts): AuditTypes.Product {
  const blocked = readRobots(SEARCH_BOTS, artifacts)?.filter(({ allowed }) => !allowed);
  if (!blocked) return { score: null, notApplicable: true };
  return blocked.length > 0 ? { score: 0, details: Audit.makeTableDetails(BOT_HEADINGS, blocked) } : { score: 1 };
}

export function listTrainingBots(artifacts: GeoArtifacts): AuditTypes.Product {
  const bots = readRobots(TRAINING_BOTS, artifacts);
  if (!bots) return { score: null, notApplicable: true };
  const items = bots.map((bot) => ({ ...bot, access: bot.allowed ? "Permitido" : "Bloqueado" }));
  const headings = [...BOT_HEADINGS, { key: "access", valueType: "text" as const, label: "Acceso" }];
  return { score: 1, details: Audit.makeTableDetails(headings, items) };
}

const toWords = (text: string) => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

export function checkInitialText({ Geo: { text }, MainDocumentContent: html }: GeoArtifacts): AuditTypes.Product {
  const words = new Set(toWords(text));
  if (words.size === 0) return { score: null, notApplicable: true };
  // No DOM in a service worker, and it only has to find words. Anything unclosed goes to the end, as in a browser; that
  // also keeps the time linear with hostile HTML.
  const initial = new Set(
    toWords(html.replace(/<(script|style|template)\b.*?(?:<\/\1|$)|<!--.*?(?:-->|$)|<[^>]*(?:>|$)/gis, " ")),
  );
  const share = [...words].filter((word) => initial.has(word)).length / words.size;
  return { score: share >= MIN_INITIAL_TEXT ? 1 : 0, displayValue: `${Math.floor(share * 100)} % del texto` };
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

/** Types of the entities of a JSON-LD block. */
function readTypes(json: string): string[] {
  const data: unknown = JSON.parse(json);
  const entities = (Array.isArray(data) ? data : [data])
    .filter(isObject)
    .flatMap((entity) => (Array.isArray(entity["@graph"]) ? entity["@graph"].filter(isObject) : [entity]));
  return entities.flatMap((entity) => entity["@type"] ?? []).filter((type) => typeof type === "string");
}

export function checkStructuredData({ Geo: { jsonLd, otherData } }: GeoArtifacts): AuditTypes.Product {
  if (jsonLd.length === 0) {
    return otherData > 0 ? { score: 1 } : { score: 0, explanation: "La página no tiene datos estructurados." };
  }
  const items = jsonLd.map((json) => {
    const source = json.trim().slice(0, 200);
    try {
      const types = readTypes(json);
      return { source, valid: types.length > 0, result: types.join(", ") || "Falta @type" };
    } catch {
      return { source, valid: false, result: "El JSON no es válido" };
    }
  });
  const details = Audit.makeTableDetails(
    [
      { key: "result", valueType: "text", label: "Tipos o problema" },
      { key: "source", valueType: "code", label: "JSON-LD" },
    ],
    items,
  );
  return { score: items.every(({ valid }) => valid) ? 1 : 0, details };
}

const createAudit = (meta: AuditTypes.Meta, check: (artifacts: GeoArtifacts) => AuditTypes.Product) =>
  class extends Audit {
    static override get meta() {
      return meta;
    }

    static override audit(artifacts: Artifacts) {
      return check(artifacts as unknown as GeoArtifacts);
    }
  };

const GEO = "Geo" as keyof Artifacts;

export const geoConfig = {
  artifacts: [{ id: "Geo", gatherer: { instance: new GeoGatherer() } }],
  audits: [
    createAudit(
      {
        id: "geo-search-bots",
        title: "Los buscadores con IA pueden leer la página",
        failureTitle: "`robots.txt` bloquea a buscadores con IA",
        description:
          "Si un asistente no puede leer la página, no puede citarla en sus respuestas. Rastreadores de " +
          "[OpenAI](https://developers.openai.com/api/docs/bots), " +
          "[Anthropic](https://support.claude.com/en/articles/8896518-does-anthropic-crawl-data-from-the-web-and-how-can-site-owners-block-the-crawler), " +
          "[Perplexity](https://docs.perplexity.ai/docs/resources/perplexity-crawlers) y " +
          "[Google](https://developers.google.com/crawling/docs/crawlers-fetchers/google-common-crawlers).",
        requiredArtifacts: ["RobotsTxt", "URL"],
      },
      checkSearchBots,
    ),
    createAudit(
      {
        id: "geo-training-bots",
        title: "Uso de la página para entrenar modelos de IA",
        description:
          "Qué permite `robots.txt`. Bloquearlos es decisión tuya: la página puede seguir saliendo en los buscadores.",
        scoreDisplayMode: "informative",
        requiredArtifacts: ["RobotsTxt", "URL"],
      },
      listTrainingBots,
    ),
    createAudit(
      {
        id: "geo-initial-text",
        title: "El texto está en el HTML inicial",
        failureTitle: "Parte del texto solo aparece al ejecutar JavaScript",
        description:
          "Hay rastreadores que no ejecutan JavaScript y solo leen el HTML que envía el servidor. Se aprueba con el " +
          "80 % de las palabras, un límite propio de esta extensión.",
        requiredArtifacts: ["MainDocumentContent", GEO],
      },
      checkInitialText,
    ),
    createAudit(
      {
        id: "geo-structured-data",
        title: "La página tiene datos estructurados",
        failureTitle: "Faltan datos estructurados o tienen errores",
        description:
          "Dicen de forma explícita qué describe la página: un artículo, un producto, una empresa… Se revisa el " +
          "formato, no si las propiedades son las correctas. " +
          "[Más información](https://developers.google.com/search/docs/appearance/structured-data/intro-structured-data).",
        requiredArtifacts: [GEO],
      },
      checkStructuredData,
    ),
  ].map((implementation) => ({ implementation })),
  groups: {
    "geo-read": { title: "Lectura" },
    "geo-understand": { title: "Comprensión" },
  },
  categories: {
    geo: {
      title: "GEO",
      description:
        "Comprueba si buscadores y agentes con IA pueden leer, entender y usar la página. No predice si la citarán.",
      auditRefs: [
        { id: "geo-search-bots", weight: 1, group: "geo-read" },
        { id: "is-crawlable", weight: 1, group: "geo-read" },
        { id: "geo-initial-text", weight: 1, group: "geo-read" },
        { id: "geo-training-bots", weight: 0, group: "geo-read" },
        { id: "geo-structured-data", weight: 1, group: "geo-understand" },
        { id: "agent-accessibility-tree", weight: 1, group: "geo-understand" },
        { id: "llms-txt", weight: 1, group: "agent-discoverability" },
        { id: "ard-schema", weight: 1, group: "agent-discoverability" },
        { id: "webmcp-form-coverage", weight: 1, group: "webmcp" },
        { id: "webmcp-registered-tools", weight: 1, group: "webmcp" },
        { id: "webmcp-schema-validity", weight: 1, group: "webmcp" },
      ],
    },
  },
} satisfies Config;

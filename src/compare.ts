import type { Result } from "lighthouse";
import { DEVICES, isDevice, isWebPage } from "./audit";
import { formatScore, isFailed } from "./markdown";

/** The largest report seen is under 4 MB. */
export const MAX_SIZE = 20 * 2 ** 20;

/** What the comparison needs of a report that comes from a file. */
export interface Previous {
  page: string;
  device: string;
  date: Date;
  version: string;
  scores: Map<string, number | null>;
  audits: Map<string, { score: number | null; scoreDisplayMode: string; displayValue: string }>;
}

export interface Change {
  title: string;
  before: string;
  after: string;
  /** Points won or lost. Only scores have it. */
  points?: number;
}

export interface Comparison {
  date: Date;
  warnings: string[];
  scores: Change[];
  metrics: Change[];
  fixed: string[];
  broken: string[];
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const toText = (value: unknown) => (typeof value === "string" ? value : "");
const toScore = (value: unknown) => (typeof value === "number" && value >= 0 && value <= 1 ? value : null);
const listRecords = (value: unknown) =>
  isRecord(value) ? Object.entries(value).flatMap(([id, item]) => (isRecord(item) ? [[id, item] as const] : [])) : [];

/** Exports without private data change the parameters of the URLs, so they do not count. */
function toPage(url: string) {
  const { origin, pathname } = new URL(url);
  return `${origin}${pathname}`;
}

/** Reads a JSON export, of this extension or of Lighthouse. It throws if it is anything else. */
export function parsePrevious(text: string): Previous {
  const report: unknown = JSON.parse(text);
  if (!isRecord(report)) throw new Error("Not a report");
  const date = new Date(toText(report["fetchTime"]));
  const scores = listRecords(report["categories"]).map(([id, { score }]) => [id, toScore(score)] as const);
  if (Number.isNaN(date.getTime()) || scores.length === 0) throw new Error("Not a report");
  const url = toText(report["finalDisplayedUrl"]);
  if (!isWebPage(url)) throw new Error("Not a report of a web page");
  const settings = report["configSettings"];
  return {
    page: toPage(url),
    device: isRecord(settings) ? toText(settings["formFactor"]) : "",
    date,
    version: toText(report["lighthouseVersion"]),
    scores: new Map(scores),
    audits: new Map(
      listRecords(report["audits"]).map(([id, { score, scoreDisplayMode, displayValue }]) => [
        id,
        { score: toScore(score), scoreDisplayMode: toText(scoreDisplayMode), displayValue: toText(displayValue) },
      ]),
    ),
  };
}

/** What changed since a previous report, only with what both have. */
export function compare(previous: Previous, current: Result): Comparison {
  const { formFactor } = current.configSettings;
  const warnings: string[] = [];
  if (previous.page !== toPage(current.finalDisplayedUrl ?? "")) {
    warnings.push(`El informe anterior es de otra página: \`${previous.page}\``);
  }
  if (previous.device !== formFactor) {
    const device = isDevice(previous.device) ? DEVICES[previous.device] : "otro dispositivo";
    warnings.push(`El informe anterior es de ${device}, así que las notas no son comparables.`);
  }
  if (previous.version !== current.lighthouseVersion) {
    warnings.push("El informe anterior es de otra versión de Lighthouse, que puede puntuar distinto.");
  }

  const comparison: Comparison = { date: previous.date, warnings, scores: [], metrics: [], fixed: [], broken: [] };
  const seen = new Set<string>();
  for (const [id, { title, score, auditRefs }] of Object.entries(current.categories)) {
    const before = previous.scores.get(id);
    if (before === undefined) continue;
    comparison.scores.push({
      title,
      before: formatScore(before),
      after: formatScore(score),
      ...(before !== null && score !== null && { points: Math.round(score * 100) - Math.round(before * 100) }),
    });
    for (const { id: auditId, group } of auditRefs) {
      const old = previous.audits.get(auditId);
      const audit = current.audits[auditId];
      if (!old || !audit || group === "hidden" || seen.has(auditId)) continue;
      seen.add(auditId);
      if (group === "metrics") {
        comparison.metrics.push({ title: audit.title, before: old.displayValue, after: audit.displayValue ?? "" });
      } else if (old.scoreDisplayMode !== "error" && audit.scoreDisplayMode !== "error") {
        // what a person has to check now is neither fixed nor broken
        if (isFailed(old) && !isFailed(audit) && audit.scoreDisplayMode !== "manual")
          comparison.fixed.push(audit.title);
        if (!isFailed(old) && isFailed(audit) && old.scoreDisplayMode !== "manual") comparison.broken.push(audit.title);
      }
    }
  }
  return comparison;
}

export const formatDay = (date: Date) => date.toLocaleString("es", { dateStyle: "long", timeStyle: "short" });
export const formatPoints = (points: number) => `${points > 0 ? "+" : "−"}${Math.abs(points)}`;

function create(tag: string, className: string, ...children: (Node | string)[]) {
  const node = document.createElement(tag);
  node.className = className;
  node.append(...children);
  return node;
}

function createTable(caption: string, changes: Change[]) {
  const table = create("table", "w-full text-left tabular-nums", create("caption", "sr-only", caption));
  const heading = (text: string) => {
    const cell = create("th", "py-1 pr-4 font-medium text-muted-foreground", text);
    cell.setAttribute("scope", "col");
    return cell;
  };
  table.append(create("thead", "", create("tr", "border-b", ...[caption, "Antes", "Ahora"].map(heading))));
  const rows = changes.map(({ title, before, after, points }) => {
    const name = create("th", "py-1 pr-4 font-normal", title);
    name.setAttribute("scope", "row");
    const now = create("td", "py-1 font-mono", after || "—");
    if (points) {
      const color = points > 0 ? "text-success" : "text-destructive";
      now.append(" ", create("span", color, formatPoints(points)));
    }
    return create("tr", "border-b", name, create("td", "py-1 pr-4 font-mono", before || "—"), now);
  });
  table.append(create("tbody", "", ...rows));
  return table;
}

function createList(title: string, items: string[]) {
  const list = create("ul", "list-disc pl-5", ...items.map((item) => create("li", "", item.replaceAll("`", ""))));
  return create("div", "", create("h3", "text-sm", `${title} (${items.length})`), items.length > 0 ? list : "Ninguno.");
}

/** The comparison as page content. Titles of the file are never markup. */
export function renderComparison({ date, warnings, scores, metrics, fixed, broken }: Comparison): Node[] {
  const nodes = [create("h2", "text-base", `Cambios desde el ${formatDay(date)}`)];
  nodes.push(...warnings.map((warning) => create("p", "text-destructive", warning.replaceAll("`", ""))));
  if (scores.length === 0) return [...nodes, create("p", "", "Los dos informes no tienen ninguna categoría en común.")];
  const tables = [createTable("Categoría", scores)];
  if (metrics.length > 0) tables.push(createTable("Métrica", metrics));
  nodes.push(create("div", "grid items-start gap-6 sm:grid-cols-2", ...tables));
  if (metrics.length > 0) {
    const text = "Rendimiento varía entre auditorías de la misma página: no te fíes de un cambio pequeño.";
    nodes.push(create("p", "text-muted-foreground", text));
  }
  const lists = [createList("Resueltos", fixed), createList("Nuevos problemas", broken)];
  nodes.push(create("div", "grid items-start gap-6 sm:grid-cols-2", ...lists));
  return nodes;
}

import type { Result } from "lighthouse";
import { type Change, type Comparison, formatDay, formatPoints } from "./compare";
import { type Review, STATUSES } from "./review";

type Audit = Result["audits"][string];
interface Heading {
  key: string | null;
  valueType: string;
}

const MAX_ITEMS = 20;
const NOT_JUDGED = new Set(["informative", "manual", "notApplicable"]);

const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();

/** Text of the page as code, so that it cannot add Markdown of its own. */
function toCode(text: string) {
  const longest = Math.max(0, ...(text.match(/`+/g) ?? []).map(({ length }) => length));
  const fence = "`".repeat(longest + 1);
  return longest > 0 ? `${fence} ${oneLine(text)} ${fence}` : `\`${oneLine(text)}\``;
}

function formatValue(value: unknown, valueType: string): string {
  if (typeof value === "number") {
    if (valueType === "bytes") return `${Math.round(value / 1024)} KiB`;
    if (valueType === "ms" || valueType === "timespanMs") return `${Math.round(value)} ms`;
    return String(Math.round(value * 1000) / 1000);
  }
  if (typeof value === "string") return value.trim() && toCode(value);
  if (typeof value !== "object" || value === null) return "";
  // nodes, source locations, links, code and nested numbers
  const cell = value as { selector?: string; url?: string; line?: number; text?: string; value?: unknown };
  if (cell.selector) return toCode(cell.selector);
  if (cell.url) return toCode(cell.line === undefined ? cell.url : `${cell.url}:${cell.line + 1}`);
  return formatValue(cell.text ?? cell.value, valueType);
}

function formatItems({ details }: Audit): string[] {
  if (details?.type !== "table" && details?.type !== "opportunity") return [];
  const headings = details.headings as Heading[];
  const items = details.items as Record<string, unknown>[];
  const lines = items
    .map((item) => headings.map(({ key, valueType }) => (key ? formatValue(item[key], valueType) : "")))
    .map((cells) => cells.filter(Boolean).join(" · "))
    .filter(Boolean);
  const more = lines.length > MAX_ITEMS ? [`… y ${lines.length - MAX_ITEMS} más`] : [];
  return [...lines.slice(0, MAX_ITEMS), ...more].map((line) => `  - ${line}`);
}

/** Whether an audit has something to fix. */
export const isFailed = ({ score, scoreDisplayMode }: { score: number | null; scoreDisplayMode: string }) =>
  !NOT_JUDGED.has(scoreDisplayMode) && (score ?? 0) < 0.9;
export const formatScore = (score: number | null) => (score === null ? "—" : String(Math.round(score * 100)));
const withValue = ({ title, displayValue }: Audit) => (displayValue ? `${title}: ${displayValue}` : title);

function formatChanges(name: string, changes: Change[]) {
  if (changes.length === 0) return [];
  const rows = changes.map(
    ({ title, before, after, points }) =>
      // the value before comes from a file
      `| ${title} | ${before ? toCode(before.replaceAll("|", "")) : "—"} | ${after || "—"}${points ? ` (${formatPoints(points)})` : ""} |`,
  );
  return ["", `| ${name} | Antes | Ahora |`, "| --- | --- | --- |", ...rows];
}

const formatList = (name: string, titles: string[]) =>
  titles.length > 0 ? ["", `${name} (${titles.length}):`, "", ...titles.map((title) => `- ${title}`)] : [];

function formatComparison({ date, warnings, scores, metrics, fixed, broken }: Comparison) {
  const lines = ["", `## Cambios desde el ${formatDay(date)}`, ...warnings.flatMap((warning) => ["", `> ${warning}`])];
  if (scores.length === 0) return [...lines, "", "Los dos informes no tienen ninguna categoría en común."];
  lines.push(...formatChanges("Categoría", scores), ...formatChanges("Métrica", metrics));
  return [...lines, ...formatList("Resueltos", fixed), ...formatList("Nuevos problemas", broken)];
}

/** The scores and what has to be fixed or checked by hand, for an issue or an AI assistant. */
export function toMarkdown(result: Result, device: string, review: Review = {}, comparison?: Comparison): string {
  const categories = Object.values(result.categories).map((category) => ({
    ...category,
    refs: category.auditRefs.flatMap(({ id, group }) => {
      const audit = result.audits[id];
      return audit && group !== "hidden" ? [{ id, audit, group }] : [];
    }),
  }));

  const lines = [
    `# Informe de ${result.finalDisplayedUrl}`,
    "",
    `${device} · ${result.fetchTime} · Lighthouse ${result.lighthouseVersion}`,
    "",
    "| Categoría | Nota |",
    "| --- | --- |",
    ...categories.map(({ title, score }) => `| ${title} | ${formatScore(score)} |`),
  ];
  if (comparison) lines.push(...formatComparison(comparison));
  for (const { title, refs } of categories) {
    const metrics = refs.filter(({ group }) => group === "metrics").map(({ audit }) => audit);
    const failed = refs.filter(({ audit, group }) => group !== "metrics" && isFailed(audit)).map(({ audit }) => audit);
    const manual = refs.filter(({ audit }) => audit.scoreDisplayMode === "manual");

    lines.push("", `## ${title}`, "");
    if (metrics.length > 0) lines.push(...metrics.map((audit) => `- ${withValue(audit)}`), "");
    if (failed.length === 0) lines.push("Sin problemas detectados.");
    for (const audit of failed) {
      lines.push(
        `- **${withValue(audit)}**`,
        `  ${oneLine(audit.errorMessage ?? audit.explanation ?? audit.description)}`,
      );
      lines.push(...formatItems(audit));
    }
    if (manual.length > 0) lines.push("", "Para revisar a mano:", "");
    for (const { id, audit } of manual) {
      const { status, note } = review[id] ?? {};
      lines.push(`- ${audit.title}${status ? `: **${STATUSES[status]}**` : ""}${note ? `. ${oneLine(note)}` : ""}`);
    }
  }
  return `${lines.join("\n")}\n`;
}

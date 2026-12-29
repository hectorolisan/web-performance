import type { Result } from "lighthouse";
import { expect, it } from "vitest";
import type { Comparison } from "./compare";
import { toMarkdown } from "./markdown";
import type { Review } from "./review";

const audit = (scoreDisplayMode: string, score: number | null, more: object = {}) => ({
  title: "Título",
  description: "Por qué\nimporta",
  scoreDisplayMode,
  score,
  ...more,
});
const report = (
  audits: Record<string, object>,
  groups: Record<string, string> = {},
  review: Review = {},
  comparison?: Comparison,
) =>
  toMarkdown(
    {
      finalDisplayedUrl: "https://a.dev/",
      fetchTime: "2026-12-29T10:00:00.000Z",
      lighthouseVersion: "13.9.1",
      categories: {
        seo: { title: "SEO", score: 0.915, auditRefs: Object.keys(audits).map((id) => ({ id, group: groups[id] })) },
      },
      audits,
    } as unknown as Result,
    "Mobile",
    review,
    comparison,
  );

it("lists the scores, the problems and what to check by hand", () => {
  const markdown = report(
    {
      lcp: audit("numeric", 0.5, { title: "LCP", displayValue: "3,1 s" }),
      bad: audit("binary", 0, { title: "Falta el título" }),
      good: audit("binary", 1, { title: "Bien" }),
      info: audit("informative", null, { title: "Dato" }),
      hand: audit("manual", null, { title: "Orden del foco" }),
      secret: audit("binary", 0, { title: "Oculta" }),
    },
    { lcp: "metrics", secret: "hidden" },
  );
  expect(markdown).toContain("| SEO | 92 |");
  expect(markdown).toContain("- LCP: 3,1 s\n");
  expect(markdown).toContain("- **Falta el título**\n  Por qué importa");
  expect(markdown).toContain("Para revisar a mano:\n\n- Orden del foco");
  expect(markdown).not.toMatch(/Bien|Dato|Oculta/);
});

it("adds the manual review", () => {
  const audits = {
    hand: audit("manual", null, { title: "Orden del foco" }),
    next: audit("manual", null, { title: "Teclado" }),
  };
  const markdown = report(
    audits,
    {},
    { hand: { status: "fail", note: "Salta\nel menú" }, next: { note: "Por mirar" } },
  );
  expect(markdown).toContain("- Orden del foco: **Falla**. Salta el menú\n- Teclado. Por mirar\n");
});

it("adds the comparison, with the values of the file as code", () => {
  const comparison: Comparison = {
    date: new Date("2026-01-02T10:00:00Z"),
    warnings: ["El informe anterior es de otra página: `https://b.dev/`"],
    scores: [{ title: "SEO", before: "50", after: "92", points: 42 }],
    metrics: [{ title: "LCP", before: "[x](https://b.dev) |", after: "" }],
    fixed: ["Título"],
    broken: [],
  };
  const markdown = report({}, {}, {}, comparison);
  expect(markdown).toContain("## Cambios desde el 2 de enero de 2026");
  expect(markdown).toContain("> El informe anterior es de otra página: `https://b.dev/`");
  expect(markdown).toContain("| SEO | `50` | 92 (+42) |");
  expect(markdown).toContain("| LCP | `[x](https://b.dev)` | — |");
  expect(markdown).toContain("Resueltos (1):\n\n- Título\n");
  expect(markdown).not.toContain("Nuevos problemas");
  expect(report({})).not.toContain("Cambios desde");
});

it("says that a category has no problems", () => {
  expect(report({ good: audit("binary", 1) })).toContain("Sin problemas detectados.");
});

it("describes where each problem is, without letting the page add Markdown", () => {
  const headings = ["node", "source", "wastedBytes", "label"].map((key) => ({
    key,
    valueType: key === "wastedBytes" ? "bytes" : "text",
  }));
  const items = [
    { node: { type: "node", selector: "main > a" }, wastedBytes: 2048, label: "`x`\n# Título falso" },
    { source: { type: "source-location", url: "https://a.dev/a.js", line: 0, column: 4 } },
  ];
  const markdown = report({ bad: audit("metricSavings", 0, { details: { type: "table", headings, items } }) });
  expect(markdown).toContain("  - `main > a` · 2 KiB · `` `x` # Título falso ``\n  - `https://a.dev/a.js:1`");
});

it("cuts long lists", () => {
  const items = Array.from({ length: 25 }, (_, index) => ({ url: `https://a.dev/${index}` }));
  const details = { type: "opportunity", headings: [{ key: "url", valueType: "url" }], items };
  const markdown = report({ bad: audit("metricSavings", 0, { details }) });
  expect(markdown).toContain("`https://a.dev/19`\n  - … y 5 más");
  expect(markdown).not.toContain("https://a.dev/20");
});

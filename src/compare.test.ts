// @vitest-environment jsdom
import type { Result } from "lighthouse";
import { expect, it } from "vitest";
import { compare, parsePrevious, renderComparison } from "./compare";

const audit = (score: number | null, scoreDisplayMode = "binary", more = {}) => ({ score, scoreDisplayMode, ...more });
const report = (audits: Record<string, object>, more = {}) => ({
  finalDisplayedUrl: "https://a.dev/panel?token=1",
  fetchTime: "2026-01-02T10:00:00.000Z",
  lighthouseVersion: "13.9.1",
  configSettings: { formFactor: "mobile" },
  categories: {
    seo: {
      title: "SEO",
      score: 0.5,
      auditRefs: Object.keys(audits).map((id) => ({ id, weight: 1, ...(id === "lcp" && { group: "metrics" }) })),
    },
  },
  audits: Object.fromEntries(Object.entries(audits).map(([id, item]) => [id, { title: id, ...item }])),
  ...more,
});
const run = (before: object, after: object) =>
  compare(parsePrevious(JSON.stringify(before)), after as unknown as Result);

it("compares scores, metrics and problems", () => {
  const before = report({
    lcp: audit(0.4, "numeric", { displayValue: "4,0 s" }),
    fixed: audit(0),
    gone: audit(0),
    broken: audit(1),
    appears: audit(null, "notApplicable"),
    same: audit(0),
    failed: audit(null, "error"),
    toReview: audit(0),
    reviewed: audit(null, "manual"),
    removed: audit(0),
  });
  const after = report({
    lcp: audit(1, "numeric", { displayValue: "1,0 s" }),
    fixed: audit(1),
    gone: audit(null, "notApplicable"),
    broken: audit(0),
    appears: audit(0.5, "metricSavings"),
    same: audit(0),
    failed: audit(1),
    toReview: audit(null, "manual"),
    reviewed: audit(0),
    added: audit(0),
  });
  after.categories.seo.score = 0.92;
  expect(run(before, after)).toMatchObject({
    warnings: [],
    scores: [{ title: "SEO", before: "50", after: "92", points: 42 }],
    metrics: [{ title: "lcp", before: "4,0 s", after: "1,0 s" }],
    fixed: ["fixed", "gone"],
    broken: ["broken", "appears"],
  });
});

it("accepts an export without private data and warns when it is not comparable", () => {
  const current = report({ a: audit(1) });
  expect(run(report({ a: audit(1) }, { finalDisplayedUrl: "https://a.dev/panel?…" }), current).warnings).toEqual([]);
  const other = {
    finalDisplayedUrl: "https://b.dev/",
    configSettings: { formFactor: "desktop" },
    lighthouseVersion: "12",
  };
  expect(run(report({}, other), current).warnings).toEqual([
    "El informe anterior es de otra página: `https://b.dev/`",
    "El informe anterior es de Desktop, así que las notas no son comparables.",
    "El informe anterior es de otra versión de Lighthouse, que puede puntuar distinto.",
  ]);
});

it.each([
  "",
  "null",
  "[]",
  "{}",
  JSON.stringify(report({}, { categories: {} })),
  JSON.stringify(report({}, { fetchTime: "ayer" })),
  JSON.stringify(report({}, { finalDisplayedUrl: 3 })),
  JSON.stringify(report({}, { finalDisplayedUrl: "javascript:alert(1)" })),
])("rejects what is not a report: %s", (text) => {
  expect(() => parsePrevious(text)).toThrow();
});

it("shows the file as text and leaves out values that are not valid", () => {
  const before = report(
    { lcp: audit(0, "numeric", { displayValue: "<img src=x>" }), other: null as unknown as object },
    { categories: { seo: { score: 7 }, ["__proto__"]: { score: 1 } } },
  );
  document.body.replaceChildren(...renderComparison(run(before, report({ lcp: audit(1, "numeric") }))));
  expect(document.querySelector("img")).toBeNull();
  const rows = [...document.querySelectorAll("tbody tr")].map((row) =>
    [...row.children].map(({ textContent }) => textContent),
  );
  expect(rows).toEqual([
    ["SEO", "—", "50"],
    ["lcp", "<img src=x>", "—"],
  ]);
  expect(document.body.textContent).toContain("Nuevos problemas (0)Ninguno.");
});

it("says that there is nothing in common", () => {
  const before = report({}, { categories: { performance: { score: 1 } } });
  document.body.replaceChildren(...renderComparison(run(before, report({}))));
  expect(document.body.textContent).toContain("ninguna categoría en común");
});

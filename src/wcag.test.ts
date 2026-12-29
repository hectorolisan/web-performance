import { initializeConfig } from "lighthouse/core/config/config.js";
import { expect, it } from "vitest";
import { judge, type AxeArtifact, type Rule, wcagConfig } from "./wcag";

const node = { selector: "a", snippet: "<a>" } as Rule["nodes"][number]["node"];
const rule = (...tags: string[]): Rule => ({
  id: "color-contrast",
  help: "Help",
  tags,
  nodes: Array.from({ length: 40 }, () => ({ node })),
});
const results = (changes: Partial<AxeArtifact>): AxeArtifact => ({
  violations: [],
  doubts: [],
  passes: [],
  ...changes,
});

it("fails with the elements to fix, even if other rules pass", () => {
  const result = judge("1.4.3", results({ violations: [rule("wcag2aa", "wcag143")], passes: [rule("wcag143")] }));
  const help = "Los elementos deben tener un contraste de colores suficiente";
  const items = Array.from({ length: 30 }, () => ({ help, node: { type: "node", selector: "a" } }));
  expect(result).toMatchObject({ score: 0, details: { items } });
});

it("does not mix criteria with a similar number", () => {
  const artifact = results({ violations: [rule("wcag1412")], passes: [rule("wcag141")] });
  expect(judge("1.4.1", artifact).score).toBe(1);
  expect(judge("1.4.12", artifact).score).toBe(0);
});

it("ignores the experimental rules that Lighthouse runs", () => {
  expect(
    judge("1.3.1", results({ violations: [rule("wcag131", "experimental")], passes: [rule("wcag131")] })).score,
  ).toBe(1);
});

it("leaves for a person what axe cannot decide", () => {
  const doubt = judge("1.4.3", results({ doubts: [rule("wcag143")], passes: [rule("wcag143")] }));
  expect(doubt).toMatchObject({ score: null, scoreDisplayMode: "manual", details: { type: "table" } });
  expect(judge("2.4.3", results({}))).toEqual({ score: null, scoreDisplayMode: "manual" });
});

it("has the 55 criteria of levels A and AA, each with its audit", () => {
  const ids = wcagConfig.audits.map(({ implementation }) => implementation.meta.id);
  expect(new Set(ids).size).toBe(55);
  expect(wcagConfig.categories.wcag.auditRefs.map(({ id }) => id)).toEqual(ids);
});

it("is a valid Lighthouse configuration", async () => {
  const config = { extends: "lighthouse:default", ...wcagConfig };
  const { resolvedConfig } = await initializeConfig("navigation", config, { onlyCategories: ["wcag"] });
  expect(resolvedConfig.audits).toHaveLength(55);
});

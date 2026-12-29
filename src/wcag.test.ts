import { initializeConfig } from "lighthouse/core/config/config.js";
import { expect, it } from "vitest";
import { judge, type Rule, type WcagArtifact, wcagConfig } from "./wcag";

const rule = (...tags: string[]): Rule => ({ help: "Ayuda", tags, nodes: [{ type: "node", selector: "a" }] });
const results = (changes: Partial<WcagArtifact>): WcagArtifact => ({
  violations: [],
  incomplete: [],
  passes: [],
  ...changes,
});

it("fails with the elements to fix, even if other rules pass", () => {
  const result = judge("1.4.3", results({ violations: [rule("wcag2aa", "wcag143")], passes: [rule("wcag143")] }));
  expect(result).toMatchObject({ score: 0, details: { items: [{ help: "Ayuda", node: { selector: "a" } }] } });
});

it("does not mix criteria with a similar number", () => {
  const artifact = results({ violations: [rule("wcag1412")], passes: [rule("wcag141")] });
  expect(judge("1.4.1", artifact).score).toBe(1);
  expect(judge("1.4.12", artifact).score).toBe(0);
});

it("leaves for a person what axe cannot decide", () => {
  const doubt = judge("1.4.3", results({ incomplete: [rule("wcag143")], passes: [rule("wcag143")] }));
  expect(doubt).toMatchObject({ score: null, scoreDisplayMode: "manual", details: { items: [{ help: "Ayuda" }] } });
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

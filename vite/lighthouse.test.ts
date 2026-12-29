import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { expect, it } from "vitest";
import { lighthouse } from "./lighthouse.ts";

type Hooks = Record<"load" | "transform" | "resolveId", (...args: string[]) => string | { code: string } | undefined>;
const plugin = lighthouse() as unknown as Hooks;
const path = (file: string) => createRequire(import.meta.url).resolve(`lighthouse/${file}`);
const transform = (file: string) => {
  const result = plugin.transform(readFileSync(path(file), "utf8"), path(file));
  return typeof result === "object" ? result.code : "";
};

it("bundles every audit and gatherer under the name Lighthouse uses", () => {
  const code = transform("core/config/config-helpers.js");
  expect(code).toContain('["../audits/seo/canonical", import("../audits/seo/canonical.js")]');
  expect(code).toContain('["../gather/gatherers/trace", import("../gather/gatherers/trace.js")]');
  expect(code).not.toContain("canonical.d");
});

it("runs axe once for Accessibility and WCAG", () => {
  const code = transform("core/gather/gatherers/accessibility.js");
  expect(code).toContain("'wcag22aa'");
  expect(code).toContain("doubts: axeResults.incomplete");
  expect(code).not.toContain("'nested-interactive'");
  expect(code).toContain("'duplicate-id': {enabled: false}");
});

it("gives modules a fixed location", () => {
  expect(transform("core/audits/bf-cache.js")).toContain('createIcuMessageFn("/lh/core/audits/bf-cache.js"');
  expect(transform("shared/root.js")).not.toContain("import.meta");
});

it("replaces Node modules and keeps only the Spanish texts", () => {
  expect(plugin.resolveId("node:fs")).toBe("\0shim:fs");
  expect(plugin.load("\0shim:fs")).toContain("/lh/core/audits/seo");
  expect(plugin.load(path("shared/localization/locales.js"))).toContain("locales = { es }");
});

import type { Result } from "lighthouse";
import { expect, it } from "vitest";
import { redact } from "./redact";

const report = (audits: object) =>
  ({
    finalDisplayedUrl: "https://ana:clave@a.dev/panel?session=1#saldo",
    audits,
    runWarnings: ["Se redirigió a https://a.dev/otra?token=2"],
    i18n: { rendererFormattedStrings: { a: "b" }, icuMessagePaths: { x: [{ values: { url: "?token=3" } }] } },
    fullPageScreenshot: { screenshot: { data: "data:image/webp;base64,AAAA" }, nodes: {} },
  }) as unknown as Result;
const items = (id: string, item: object) =>
  (
    redact(report({ [id]: { title: "T", details: { type: "table", items: [item] } } })).audits[id]!.details as {
      items: object[];
    }
  ).items[0];

it("removes screenshots and the parameters of the URLs", () => {
  const audits = {
    "final-screenshot": { details: { data: "data:image/jpeg;base64,AAAA" } },
    a: { title: "¿Qué es?", description: "[Más](https://web.dev/x?hl=es#y)", explanation: "Falla /api?key=4" },
  };
  const result = redact(report(audits));
  expect(result.finalDisplayedUrl).toBe("https://a.dev/panel?…");
  expect(result.runWarnings).toEqual(["Se redirigió a https://a.dev/otra?…"]);
  expect(result.fullPageScreenshot).toBeNull();
  expect(result.audits["final-screenshot"]!.details).toBeUndefined();
  expect(result.audits["a"]).toEqual({ ...audits.a, explanation: "Falla /api?…" });
  expect(JSON.stringify(result)).not.toContain("token");
});

it("keeps where an element is and hides what it says", () => {
  const node = {
    type: "node",
    selector: "main > div#ana/x?y",
    nodeLabel: "Saldo de Ana",
    snippet:
      '<input class="w-1/2" aria-hidden="true" aria-label="Cuenta de Ana" value="ES91" data-user="7" src="a.png" href="/c?t=1&amp;u=ana@a.dev">',
  };
  expect(items("label", { node })).toEqual({
    node: {
      ...node,
      nodeLabel: node.selector,
      snippet:
        '<input class="w-1/2" aria-hidden="true" aria-label="…" value="…" data-user="…" src="a.png" href="/c?…">',
    },
  });
});

it("hides emails, session tokens and the free text of the page", () => {
  const token = "eyJhbGci.eyJzdWIi.c2Vj";
  expect(items("a", { text: `De ana.perez@a.dev con ${token}`, size: 3 })).toEqual({ text: "De …@… con …", size: 3 });
  expect(items("errors-in-console", { description: "Clave 1234" })).toEqual({ description: "…" });
  expect(items("geo-structured-data", { source: '{"name":"Ana"}', result: "Person" })).toEqual({
    source: "…",
    result: "Person",
  });
});

it("does not change the original", () => {
  const original = report({ a: { title: "T", details: { items: [{ url: "https://a.dev/?x=1" }] } } });
  const before = JSON.stringify(original);
  redact(original);
  expect(JSON.stringify(original)).toBe(before);
});

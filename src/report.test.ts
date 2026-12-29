// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from "vitest";
import html from "../report.html?raw";
import type { Report } from "./audit";
import { createPdf } from "./pdf";
import { initReport } from "./report";

vi.mock("./pdf", () => ({ createPdf: vi.fn<typeof createPdf>() }));

vi.mock("lighthouse/report/renderer/api.js", () => ({
  renderReport: (result: { text: string }) => {
    const report = document.createElement("article");
    report.append(document.createElement("style"), result.text);
    return report;
  },
}));

type Changes = Record<string, { newValue?: Report }>;
let onChanged: (changes: Changes) => void;
let onTheme: (event: { matches: boolean }) => void;
const get = vi.fn<(key: string) => Promise<Record<string, Report>>>();
const $ = (id: string) => document.getElementById(id)!;
const RUNNING: Report = {
  url: "https://a.dev/",
  device: "mobile",
  startedAt: 1,
  status: "running",
  message: "Cargando la página…",
};

beforeEach(() => {
  history.replaceState(null, "", "?id=1");
  document.documentElement.innerHTML = html;
  document.adoptedStyleSheets = [];
  vi.stubGlobal("matchMedia", () => ({
    addEventListener: (_: string, listener: typeof onTheme) => (onTheme = listener),
  }));
  get.mockReset().mockResolvedValue({ "report:1": RUNNING });
  vi.stubGlobal("chrome", {
    storage: {
      local: { get: async () => ({ "review:https://a.dev/": { "wcag-2-4-3": { status: "pass" } } }) },
      session: { get, onChanged: { addListener: (listener: typeof onChanged) => (onChanged = listener) } },
    },
  });
});

it("follows the audit until the result, without inline styles", async () => {
  await initReport();
  expect(get).toHaveBeenCalledWith("report:1");
  expect($("status").textContent).toBe("Cargando la página…");
  expect($("page").textContent).toBe("Mobile · https://a.dev/");

  onChanged({ "report:2": { newValue: { ...RUNNING, message: "Otra" } } });
  expect($("status").textContent).toBe("Cargando la página…");

  onChanged({
    "report:1": {
      newValue: { ...RUNNING, status: "done", result: '{"text":"<b>100</b>","categories":{},"audits":{}}' },
    },
  });
  expect($("report").hidden).toBe(false);
  expect($("status").hidden).toBe(true);
  expect($("report").textContent).toBe("<b>100</b>");
  expect($("report").querySelector("style")).toBeNull();
  expect(document.adoptedStyleSheets).toHaveLength(1);

  onTheme({ matches: true });
  expect(document.querySelector("article")!.className).toBe("lh-dark");
});

it("downloads the report in each format", async () => {
  const createObjectURL = vi.fn<(blob: Blob) => string>().mockReturnValue("blob:report");
  Object.assign(URL, { createObjectURL, revokeObjectURL: () => {} });
  const names: string[] = [];
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
    names.push(this.download);
  });
  await initReport();
  expect($("export").hidden).toBe(true);
  const i18n = { rendererFormattedStrings: {} };
  const result = { finalDisplayedUrl: "https://a.dev/?token=1", categories: {}, audits: {}, i18n };
  onChanged({ "report:1": { newValue: { ...RUNNING, status: "done", result: JSON.stringify(result) } } });
  expect($("export").hidden).toBe(false);
  // the review is read from the storage
  await new Promise((resolve) => setTimeout(resolve));
  $("json").click();
  $("markdown").click();
  expect(names).toEqual(["a.dev-mobile-1970-01-01.json", "a.dev-mobile-1970-01-01.md"]);
  expect(createObjectURL.mock.calls.map(([{ type }]) => type)).toEqual(["application/json", "text/markdown"]);

  const contents = () => Promise.all(createObjectURL.mock.calls.map(([blob]) => blob.text()));
  expect((await contents()).join()).not.toContain("token=1");
  expect(JSON.parse((await contents())[0]!)).toMatchObject({ manualReview: { "wcag-2-4-3": { status: "pass" } } });
  $("redact").click();
  $("json").click();
  expect((await contents()).at(-1)).toContain("token=1");
  $("redact").click();

  let printed = "";
  const print = async () => {
    printed = $("page").textContent;
    return new Uint8Array(1);
  };
  vi.mocked(createPdf).mockRejectedValueOnce(new Error("Detached")).mockImplementationOnce(print);
  $("pdf").click();
  await vi.waitFor(() => expect($("status").textContent).toContain("No se pudo crear el PDF"));
  expect($("status").hidden).toBe(false);
  $("pdf").click();
  await vi.waitFor(() => expect(names.at(-1)).toBe("a.dev-mobile-1970-01-01.pdf"));
  expect($("status").hidden).toBe(true);
  expect(printed).toBe("Mobile · https://a.dev/?…");
  expect($("page").textContent).toBe("Mobile · https://a.dev/");
});

it("compares with the file the user chooses", async () => {
  const saved = {
    finalDisplayedUrl: "https://a.dev/",
    fetchTime: "2026-01-02T10:00:00.000Z",
    lighthouseVersion: "13.9.1",
    configSettings: { formFactor: "mobile" },
    categories: { seo: { title: "SEO", score: 1, auditRefs: [] } },
    audits: {},
    i18n: { rendererFormattedStrings: {} },
  };
  get.mockResolvedValue({ "report:1": { ...RUNNING, status: "done", result: JSON.stringify(saved) } });
  await initReport();
  const scrollIntoView = vi.fn<() => void>();
  $("comparison").scrollIntoView = scrollIntoView;
  const choose = (text: string) => {
    Object.defineProperty($("previous"), "files", { configurable: true, value: [new File([text], "a.json")] });
    $("previous").dispatchEvent(new Event("change"));
  };

  choose("{}");
  await vi.waitFor(() => expect($("status").textContent).toContain("no es un informe"));
  expect($("comparison").hidden).toBe(true);

  choose(JSON.stringify({ ...saved, categories: { seo: { score: 0.4 } } }));
  await vi.waitFor(() => expect($("comparison").hidden).toBe(false));
  expect($("status").hidden).toBe(true);
  expect($("comparison").textContent).toContain("+60");
  expect(scrollIntoView).toHaveBeenCalledOnce();

  const createObjectURL = vi.fn<(blob: Blob) => string>().mockReturnValue("blob:report");
  Object.assign(URL, { createObjectURL, revokeObjectURL: () => {} });
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  $("json").click();
  $("markdown").click();
  const [json, markdown] = await Promise.all(createObjectURL.mock.calls.map(([blob]) => blob.text()));
  expect(JSON.parse(json!)).toMatchObject({ comparison: { scores: [{ title: "SEO", points: 60 }] } });
  expect(markdown).toContain("(+60)");

  choose("{}");
  await vi.waitFor(() => expect($("comparison").hidden).toBe(true));
  $("json").click();
  expect(JSON.parse(await createObjectURL.mock.lastCall![0].text())).not.toHaveProperty("comparison");
});

it("shows errors and reports that are gone", async () => {
  get.mockResolvedValue({ "report:1": { ...RUNNING, status: "failed", message: "Auditoría cancelada." } });
  await initReport();
  expect($("status").textContent).toBe("Auditoría cancelada.");
  get.mockResolvedValue({});
  await initReport();
  expect($("status").textContent).toContain("ya no existe");
});

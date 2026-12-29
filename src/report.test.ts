// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from "vitest";
import html from "../report.html?raw";
import type { Report } from "./audit";
import { initReport } from "./report";

vi.mock("lighthouse/report/renderer/api.js", () => ({
  renderReport: (result: { text: string }) => {
    const report = document.createElement("article");
    report.append(document.createElement("style"), result.text);
    return report;
  },
}));

type Changes = Record<string, { newValue?: Report }>;
let onChanged: (changes: Changes) => void;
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
  get.mockReset().mockResolvedValue({ "report:1": RUNNING });
  vi.stubGlobal("chrome", {
    storage: { session: { get, onChanged: { addListener: (listener: typeof onChanged) => (onChanged = listener) } } },
  });
});

it("follows the audit until the result, without inline styles", async () => {
  await initReport();
  expect(get).toHaveBeenCalledWith("report:1");
  expect($("status").textContent).toBe("Cargando la página…");
  expect($("page").textContent).toBe("Mobile · https://a.dev/");

  onChanged({ "report:2": { newValue: { ...RUNNING, message: "Otra" } } });
  expect($("status").textContent).toBe("Cargando la página…");

  onChanged({ "report:1": { newValue: { ...RUNNING, status: "done", result: '{"text":"<b>100</b>"}' } } });
  expect($("report").hidden).toBe(false);
  expect($("status").hidden).toBe(true);
  expect($("report").textContent).toBe("<b>100</b>");
  expect($("report").querySelector("style")).toBeNull();
  expect(document.adoptedStyleSheets).toHaveLength(1);
});

it("shows errors and reports that are gone", async () => {
  get.mockResolvedValue({ "report:1": { ...RUNNING, status: "failed", message: "Auditoría cancelada." } });
  await initReport();
  expect($("status").textContent).toBe("Auditoría cancelada.");
  get.mockResolvedValue({});
  await initReport();
  expect($("status").textContent).toContain("ya no existe");
});

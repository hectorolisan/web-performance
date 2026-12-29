import { beforeEach, expect, it, vi } from "vitest";
import type { AuditRequest, Report } from "./audit";
import { runLighthouse } from "./lighthouse";
import { DetachedError } from "./transport";

vi.mock("./lighthouse", () => ({ runLighthouse: vi.fn<typeof runLighthouse>() }));
const run = vi.mocked(runLighthouse);

const REQUEST: AuditRequest = { tabId: 1, url: "https://a.dev/", device: "mobile", categories: ["seo"] };
const saved: Report[] = [];
const update = vi.fn<() => Promise<void>>();
const addListener =
  vi.fn<(listener: (message: unknown, sender: object, respond: (value: object) => void) => void) => void>();

vi.stubGlobal("chrome", {
  runtime: { id: "me", onMessage: { addListener } },
  storage: {
    session: {
      get: async () => ({}),
      remove: async () => {},
      set: async (items: object) => saved.push(...Object.values(items)),
    },
  },
  tabs: { get: async () => ({ index: 2, windowId: 5 }), create: async () => ({ id: 9 }), update },
});
const { audit } = await import("./background");
const listener = addListener.mock.calls[0]![0];

beforeEach(() => {
  saved.length = 0;
  run.mockReset();
  update.mockReset().mockResolvedValue();
});

it("saves each step and the result, then shows the report", async () => {
  run.mockImplementation(async (_, onStep) => {
    onStep("Cargando la página…");
    return { lighthouseVersion: "13" } as never;
  });
  await audit(REQUEST);
  expect(saved.map(({ status, message }) => [status, message])).toEqual([
    ["running", "Preparando…"],
    ["running", "Cargando la página…"],
    ["done", ""],
  ]);
  expect(saved.at(-1)?.result).toBe('{"lighthouseVersion":"13"}');
  expect(update).toHaveBeenCalledWith(9, { active: true });
});

it.each([
  [new DetachedError("canceled_by_user"), "Auditoría cancelada."],
  [new Error("Another debugger is already attached to the tab"), "Otra herramienta"],
  [new Error("Cannot attach to this target."), "no permite auditar"],
  [new Error("NO_FCP"), "NO_FCP"],
])("explains %s", async (error, text) => {
  run.mockRejectedValue(error);
  update.mockRejectedValue(new Error("No tab with id: 9"));
  await audit(REQUEST);
  expect(saved.at(-1)).toMatchObject({ status: "failed", message: expect.stringContaining(text) });
});

it("ends with an explanation when the report does not fit", async () => {
  run.mockResolvedValue({ audits: {} } as never);
  vi.spyOn(chrome.storage.session, "set").mockImplementation(async (items: object) => {
    const report = Object.values(items)[0] as Report;
    if (report.result) throw new Error("Session storage quota bytes exceeded. Values were not stored.");
    saved.push(report);
  });
  await audit(REQUEST);
  expect(saved.at(-1)).toMatchObject({ status: "failed", message: expect.stringContaining("demasiado grande") });
  vi.restoreAllMocks();
});

it("runs one audit at a time, and only for the extension itself", async () => {
  const respond = vi.fn<(value: object) => void>();
  const { promise, resolve } = Promise.withResolvers<never>();
  run.mockReturnValue(promise);

  listener(REQUEST, { id: "other" }, respond);
  listener({ ...REQUEST, url: "file:///etc/passwd" }, { id: "me" }, respond);
  expect(respond).not.toHaveBeenCalled();

  listener(REQUEST, { id: "me" }, respond);
  listener(REQUEST, { id: "me" }, respond);
  expect(respond.mock.calls).toEqual([[{ started: true }], [{ started: false }]]);
  await vi.waitFor(() => expect(run).toHaveBeenCalledOnce());
  resolve({} as never);
  await vi.waitFor(() => expect(update).toHaveBeenCalledOnce());
});

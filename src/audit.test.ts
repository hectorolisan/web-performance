import { expect, it, vi } from "vitest";
import { type AuditRequest, isAuditRequest, removeOldReports, type Report, saveReport } from "./audit";

const REQUEST: AuditRequest = { tabId: 1, url: "https://a.dev/", device: "mobile", categories: ["seo"] };

it("accepts only complete and known requests", () => {
  expect(isAuditRequest(REQUEST)).toBe(true);
  const wrong = [
    null,
    "audit",
    { ...REQUEST, tabId: "1" },
    { ...REQUEST, url: "chrome://settings" },
    { ...REQUEST, url: "javascript:alert(1)" },
    { ...REQUEST, device: "toString" },
    { ...REQUEST, categories: [] },
    { ...REQUEST, categories: ["seo", "constructor"] },
  ];
  for (const value of wrong) expect(isAuditRequest(value), JSON.stringify(value)).toBe(false);
});

it("leaves room for a new report and removes the oldest ones", async () => {
  const remove = vi.fn<(keys: string[]) => Promise<void>>().mockResolvedValue();
  const reports = Object.fromEntries([3, 1, 6, 2, 5, 4].map((startedAt) => [`report:${startedAt}`, { startedAt }]));
  vi.stubGlobal("chrome", { storage: { session: { get: async () => ({ ...reports, other: {} }), remove } } });
  await removeOldReports();
  expect(remove).toHaveBeenCalledWith(["report:2", "report:1"]);
});

it("makes room for a report by removing only the oldest ones it needs", async () => {
  const stored: Record<string, { startedAt: number }> = { "report:a": { startedAt: 1 }, "report:b": { startedAt: 2 } };
  const set = vi.fn<(items: object) => Promise<void>>(async (items) => {
    if ("report:a" in stored) throw new Error("Session storage quota bytes exceeded. Values were not stored.");
    Object.assign(stored, items);
  });
  const remove = async (key: string) => void delete stored[key];
  vi.stubGlobal("chrome", { storage: { session: { get: async () => stored, set, remove } } });
  await saveReport("new", { startedAt: 3 } as Report);
  expect(Object.keys(stored)).toEqual(["report:b", "report:new"]);

  set.mockRejectedValue(new Error("Session storage quota bytes exceeded."));
  await expect(saveReport("huge", { startedAt: 4 } as Report)).rejects.toThrow("quota");
  expect(stored).toEqual({});
});

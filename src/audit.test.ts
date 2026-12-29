import { expect, it, vi } from "vitest";
import { type AuditRequest, isAuditRequest, removeOldReports } from "./audit";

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

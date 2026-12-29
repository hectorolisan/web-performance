/** What the popup, the service worker and the report share. */

export const DEVICES = { mobile: "Mobile", desktop: "Desktop" } as const;
export type Device = keyof typeof DEVICES;

export const CATEGORIES = {
  performance: "Rendimiento",
  accessibility: "Accesibilidad",
  "best-practices": "Prácticas recomendadas",
  seo: "SEO",
  geo: "GEO",
  wcag: "WCAG 2.2",
} as const;
export type Category = keyof typeof CATEGORIES;

export interface AuditRequest {
  tabId: number;
  url: string;
  device: Device;
  categories: Category[];
}

export interface Report extends Pick<AuditRequest, "url" | "device"> {
  startedAt: number;
  status: "running" | "done" | "failed";
  /** current step or error */
  message: string;
  /** Lighthouse result as JSON: the storage sorts the keys of an object, and their order is the one of the report */
  result?: string;
}

export const isDevice = (value: unknown): value is Device => typeof value === "string" && Object.hasOwn(DEVICES, value);
export const isCategory = (value: unknown): value is Category =>
  typeof value === "string" && Object.hasOwn(CATEGORIES, value);
export const isWebPage = (url: unknown): url is string => typeof url === "string" && /^https?:\/\//.test(url);

export function isAuditRequest(value: unknown): value is AuditRequest {
  if (typeof value !== "object" || value === null) return false;
  const { tabId, url, device, categories } = value as Record<string, unknown>;
  return (
    Number.isInteger(tabId) &&
    isWebPage(url) &&
    isDevice(device) &&
    Array.isArray(categories) &&
    categories.length > 0 &&
    categories.every(isCategory)
  );
}

const PREFIX = "report:";
/** Reports kept until the browser is closed, if they fit: there is room for 10 MB and a long page can take over 3 MB. */
const MAX_REPORTS = 5;

export const reportKey = (id: string) => PREFIX + id;

/** Keys of the reports, newest first. */
async function listReports() {
  return Object.entries(await chrome.storage.session.get<Record<string, Report>>())
    .filter(([key]) => key.startsWith(PREFIX))
    .toSorted(([, a], [, b]) => b.startedAt - a.startedAt)
    .map(([key]) => key);
}

/** Saves a report, and removes the oldest ones if there is no room for it. */
export async function saveReport(id: string, report: Report) {
  const key = reportKey(id);
  const old = (await listReports()).filter((other) => other !== key);
  for (;;) {
    try {
      return await chrome.storage.session.set({ [key]: report });
    } catch (error) {
      const oldest = old.pop();
      if (!oldest || !/quota/i.test(String(error))) throw error;
      await chrome.storage.session.remove(oldest);
    }
  }
}

export async function removeOldReports() {
  await chrome.storage.session.remove((await listReports()).slice(MAX_REPORTS - 1));
}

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
/** Reports kept until the browser is closed. Each one takes about 0.5 MB, and there is room for 10 MB. */
const MAX_REPORTS = 5;

export const reportKey = (id: string) => PREFIX + id;

export async function saveReport(id: string, report: Report) {
  await chrome.storage.session.set({ [reportKey(id)]: report });
}

export async function removeOldReports() {
  const reports = Object.entries(await chrome.storage.session.get<Record<string, Report>>())
    .filter(([key]) => key.startsWith(PREFIX))
    .toSorted(([, a], [, b]) => b.startedAt - a.startedAt);
  await chrome.storage.session.remove(reports.slice(MAX_REPORTS - 1).map(([key]) => key));
}

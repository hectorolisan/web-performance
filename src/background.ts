import { type AuditRequest, isAuditRequest, removeOldReports, type Report, saveReport } from "./audit";
import { runLighthouse } from "./lighthouse";
import { DetachedError } from "./transport";

let running = false;

function explain(error: unknown) {
  if (error instanceof DetachedError) return "Auditoría cancelada.";
  const message = error instanceof Error ? error.message : String(error);
  if (/already attached/i.test(message))
    return "Otra herramienta está depurando esta pestaña. Ciérrala y prueba de nuevo.";
  if (/cannot (access|attach)/i.test(message)) return "El navegador no permite auditar esta página.";
  if (/quota/i.test(message)) return "El informe es demasiado grande para guardarlo. Prueba con menos categorías.";
  return `No se pudo auditar la página. ${message}`;
}

/** Audits a tab and leaves the report in another one, opened behind: a hidden page is not painted and cannot be measured. */
export async function audit(request: AuditRequest) {
  if (running) return;
  running = true;
  const { tabId, url, device } = request;
  const id = crypto.randomUUID();
  const report: Report = { url, device, startedAt: Date.now(), status: "running", message: "Preparando…" };
  // one write after another, so that a step never replaces the result
  let saved = removeOldReports();
  const save = (changes: Partial<Report>) => {
    Object.assign(report, changes);
    const copy = { ...report };
    // a step that could not be saved does not stop the next ones
    saved = saved.catch(() => {}).then(() => saveReport(id, copy));
    return saved;
  };

  try {
    await save({});
    const { index, windowId } = await chrome.tabs.get(tabId);
    const { id: reportTab } = await chrome.tabs.create({
      active: false,
      index: index + 1,
      url: `report.html?id=${id}`,
      windowId,
    });
    try {
      const result = await runLighthouse(request, (message) => void save({ message }).catch(() => {}));
      await save({ status: "done", message: "", result: JSON.stringify(result) });
    } catch (error) {
      await save({ status: "failed", message: explain(error), result: undefined });
    }
    // the user may have closed it
    if (reportTab !== undefined) await chrome.tabs.update(reportTab, { active: true }).catch(() => {});
  } finally {
    running = false;
  }
}

chrome.runtime.onMessage.addListener((message: unknown, sender, respond) => {
  if (sender.id !== chrome.runtime.id || !isAuditRequest(message)) return;
  respond({ started: !running });
  void audit(message);
});

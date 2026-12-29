import type { Result } from "lighthouse";
import { renderReport } from "lighthouse/report/renderer/api.js";
import { DEVICES, type Report, reportKey } from "./audit";
import { element } from "./dom";

function render(result: Result) {
  const report = renderReport(result, { omitTopbar: true, omitGlobalStyles: true, disableFireworks: true });
  // the CSP blocks its <style> elements, but not the same styles as adopted sheets
  for (const style of report.querySelectorAll("style")) {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(style.textContent);
    document.adoptedStyleSheets.push(sheet);
    style.remove();
  }
  return report;
}

export async function initReport() {
  const key = reportKey(new URLSearchParams(location.search).get("id") ?? "");
  const status = element("status", HTMLElement);
  const container = element("report", HTMLElement);

  const show = (report: Report | undefined) => {
    if (!report) {
      status.textContent = "Este informe ya no existe. Los informes se borran al cerrar el navegador.";
      return;
    }
    element("page", HTMLElement).textContent = `${DEVICES[report.device]} · ${report.url}`;
    if (report.status !== "done") {
      status.textContent = report.message;
      return;
    }
    document.title = `${new URL(report.url).hostname} · Web Performance`;
    status.hidden = true;
    container.replaceChildren(render(JSON.parse(report.result ?? "") as Result));
    container.hidden = false;
  };

  chrome.storage.session.onChanged.addListener((changes) => {
    if (changes[key]) show(changes[key].newValue as Report | undefined);
  });
  show((await chrome.storage.session.get<Record<string, Report>>(key))[key]);
}

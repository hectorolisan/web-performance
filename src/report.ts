import type { Result } from "lighthouse";
import { renderReport } from "lighthouse/report/renderer/api.js";
import { DEVICES, type Report, reportKey } from "./audit";
import { element } from "./dom";
import { toMarkdown } from "./markdown";
import { createPdf } from "./pdf";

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

function download(name: string, type: string, content: BlobPart) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([content], { type }));
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
}

export async function initReport() {
  const key = reportKey(new URLSearchParams(location.search).get("id") ?? "");
  const status = element("status", HTMLElement);
  const container = element("report", HTMLElement);

  const show = (report: Report | undefined) => {
    if (!report) {
      status.textContent =
        "Este informe ya no existe. Los informes se borran al cerrar el navegador o para dejar sitio a otros nuevos.";
      return;
    }
    element("page", HTMLElement).textContent = `${DEVICES[report.device]} · ${report.url}`;
    if (report.status !== "done") {
      status.textContent = report.message;
      return;
    }
    document.title = `${new URL(report.url).hostname} · Web Performance`;
    status.hidden = true;
    const result = JSON.parse(report.result ?? "") as Result;
    // before rendering, which changes the result
    const json = JSON.stringify(result, null, 2);
    const markdown = toMarkdown(result, DEVICES[report.device]);
    container.replaceChildren(render(result));
    container.hidden = false;

    const date = new Date(report.startedAt).toISOString().slice(0, 10);
    const name = `${new URL(report.url).hostname}-${report.device}-${date}`;
    element("json", HTMLButtonElement).onclick = () => download(`${name}.json`, "application/json", json);
    element("markdown", HTMLButtonElement).onclick = () => download(`${name}.md`, "text/markdown", markdown);
    const pdf = element("pdf", HTMLButtonElement);
    pdf.onclick = async () => {
      pdf.disabled = true;
      status.hidden = true;
      try {
        download(`${name}.pdf`, "application/pdf", await createPdf());
      } catch {
        status.textContent = "No se pudo crear el PDF. Inténtalo de nuevo sin cerrar la barra de aviso del navegador.";
        status.hidden = false;
      }
      pdf.disabled = false;
    };
    element("export", HTMLElement).hidden = false;
  };

  // Lighthouse only looks at the theme when it renders
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", ({ matches }) =>
    container.firstElementChild?.classList.toggle("lh-dark", matches),
  );
  chrome.storage.session.onChanged.addListener((changes) => {
    if (changes[key]) show(changes[key].newValue as Report | undefined);
  });
  show((await chrome.storage.session.get<Record<string, Report>>(key))[key]);
}

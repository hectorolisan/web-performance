import type { Result } from "lighthouse";
import { renderReport } from "lighthouse/report/renderer/api.js";
import { DEVICES, type Report, reportKey } from "./audit";
import { compare, type Comparison, MAX_SIZE, parsePrevious, renderComparison } from "./compare";
import { element } from "./dom";
import { toMarkdown } from "./markdown";
import { createPdf } from "./pdf";
import { redact } from "./redact";
import { addReview, loadReview, type Review } from "./review";

function render(result: Result) {
  document.adoptedStyleSheets = [];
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
    const page = element("page", HTMLElement);
    page.textContent = `${DEVICES[report.device]} · ${report.url}`;
    if (report.status !== "done") {
      status.textContent = report.message;
      return;
    }
    document.title = `${new URL(report.url).hostname} · Web Performance`;
    status.hidden = true;
    const result = JSON.parse(report.result ?? "") as Result;
    // rendering changes the result
    const shown = render(structuredClone(result));
    container.replaceChildren(shown);
    container.hidden = false;
    const review: Review = {};
    let comparison: Comparison | undefined;
    void loadReview(report.url).then((saved) => {
      Object.assign(review, saved);
      addReview(shown, result, report.url, review);
    });

    const date = new Date(report.startedAt).toISOString().slice(0, 10);
    const name = `${new URL(report.url).hostname}-${report.device}-${date}`;
    const hide = element("redact", HTMLInputElement);
    const toExport = () => (hide.checked ? redact(result) : result);
    element("json", HTMLButtonElement).onclick = () =>
      download(
        `${name}.json`,
        "application/json",
        JSON.stringify({ ...toExport(), manualReview: review, comparison }, null, 2),
      );
    element("markdown", HTMLButtonElement).onclick = () =>
      download(`${name}.md`, "text/markdown", toMarkdown(toExport(), DEVICES[report.device], review, comparison));
    const pdf = element("pdf", HTMLButtonElement);
    pdf.onclick = async () => {
      pdf.disabled = true;
      status.hidden = true;
      const { textContent: title } = page;
      try {
        if (hide.checked) {
          // the PDF is a print of this page
          const redacted = redact(result);
          page.textContent = `${DEVICES[report.device]} · ${redacted.finalDisplayedUrl}`;
          const print = render(structuredClone(redacted));
          addReview(print, redacted, report.url, review);
          container.replaceChildren(print);
        }
        download(`${name}.pdf`, "application/pdf", await createPdf());
      } catch {
        status.textContent = "No se pudo crear el PDF. Inténtalo de nuevo sin cerrar la barra de aviso del navegador.";
        status.hidden = false;
      } finally {
        page.textContent = title;
        container.replaceChildren(shown);
        pdf.disabled = false;
      }
    };
    const previous = element("previous", HTMLInputElement);
    previous.onchange = async () => {
      const file = previous.files?.[0];
      if (!file) return;
      const section = element("comparison", HTMLElement);
      status.hidden = true;
      try {
        if (file.size > MAX_SIZE) throw new Error("Too large");
        comparison = compare(parsePrevious(await file.text()), result);
        section.replaceChildren(...renderComparison(comparison));
        section.hidden = false;
        section.scrollIntoView();
      } catch {
        comparison = undefined;
        section.hidden = true;
        status.textContent = "Ese archivo no es un informe. Elige un JSON descargado desde aquí o desde Lighthouse.";
        status.hidden = false;
      }
      // choosing the same file again has to work
      previous.value = "";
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

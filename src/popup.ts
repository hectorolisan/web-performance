import { type AuditRequest, CATEGORIES, isCategory, isDevice, isWebPage } from "./audit";
import { element } from "./dom";

function createOption(value: string, label: string, checked: boolean) {
  const option = document.createElement("label");
  option.className =
    "flex cursor-pointer items-center gap-2 rounded-md px-1.5 py-1 text-xs transition-colors hover:bg-muted";
  const input = document.createElement("input");
  Object.assign(input, { type: "checkbox", name: "category", value, checked, className: "accent-primary" });
  option.append(input, label);
  return option;
}

export async function initPopup() {
  const status = element("status", HTMLElement);
  const form = element("options", HTMLFormElement);
  const button = element("audit", HTMLButtonElement);

  const skipped = new Set(localStorage.getItem("skipped")?.split(","));
  element("categories", HTMLElement).append(
    ...Object.entries(CATEGORIES).map(([id, label]) => createOption(id, label, !skipped.has(id))),
  );
  const savedDevice = localStorage.getItem("device");
  if (isDevice(savedDevice)) {
    form.querySelector<HTMLInputElement>(`[name="device"][value="${savedDevice}"]`)!.checked = true;
  }

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const { id: tabId, url } = tab ?? {};
  if (tabId === undefined || !isWebPage(url)) {
    status.textContent = "Esta página no se puede auditar. Abre una web y prueba de nuevo.";
    return;
  }
  status.textContent = url;
  status.title = url;

  const read = () => {
    const data = new FormData(form);
    const device = data.get("device");
    return { device: isDevice(device) ? device : "mobile", categories: data.getAll("category").filter(isCategory) };
  };
  const update = () => {
    const { device, categories } = read();
    button.disabled = categories.length === 0;
    localStorage.setItem("device", device);
    localStorage.setItem(
      "skipped",
      Object.keys(CATEGORIES)
        .filter((id) => !categories.some((category) => category === id))
        .join(),
    );
  };
  form.addEventListener("change", update);
  update();

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    button.disabled = true;
    try {
      const request: AuditRequest = { tabId, url, ...read() };
      const { started } = await chrome.runtime.sendMessage<AuditRequest, { started: boolean }>(request);
      if (started) window.close();
      else status.textContent = "Ya hay una auditoría en marcha. Espera a que termine.";
    } catch {
      status.textContent = "No se pudo empezar. Prueba de nuevo.";
    }
    button.disabled = false;
  });
}

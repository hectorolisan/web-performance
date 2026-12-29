import type { Result } from "lighthouse";

/** What a person decides about the criteria that need one. No status means that it is pending. */
export const STATUSES = { pass: "Cumple", fail: "Falla", na: "No aplica" } as const;
type Status = keyof typeof STATUSES;
export interface Entry {
  status?: Status;
  note?: string;
}
/** By audit, such as wcag-2-4-3. */
export type Review = Record<string, Entry>;

const isStatus = (value: unknown): value is Status => typeof value === "string" && Object.hasOwn(STATUSES, value);

/** One review for each page, whatever its parameters: a person does not start again after each audit. */
export function reviewKey(url: string) {
  const { origin, pathname } = new URL(url);
  return `review:${origin}${pathname}`;
}

export async function loadReview(url: string): Promise<Review> {
  const key = reviewKey(url);
  const saved: unknown = (await chrome.storage.local.get(key))[key];
  if (typeof saved !== "object" || saved === null) return {};
  return Object.fromEntries(
    Object.entries(saved as Record<string, Partial<Record<keyof Entry, unknown>> | null>).map(([id, entry]) => [
      id,
      {
        ...(isStatus(entry?.status) && { status: entry.status }),
        ...(typeof entry?.note === "string" && { note: entry.note }),
      },
    ]),
  );
}

let saving: Promise<void> = Promise.resolve();

/** Saves one criterion over what is stored, because the same page can be open in two reports. */
function saveEntry(url: string, id: string, entry: Entry) {
  saving = saving
    .catch(() => {})
    .then(async () => {
      const review = await loadReview(url);
      if (entry.status || entry.note) review[id] = entry;
      else delete review[id];
      if (Object.keys(review).length > 0) await chrome.storage.local.set({ [reviewKey(url)]: review });
      else await chrome.storage.local.remove(reviewKey(url));
    });
  return saving;
}

const listManual = (result: Result) =>
  Object.entries(result.audits).flatMap(([id, audit]) =>
    id.startsWith("wcag-") && audit.scoreDisplayMode === "manual" ? [{ id, title: audit.title }] : [],
  );

function createControls(title: string, entry: Entry, onChange: (entry: Entry) => void) {
  const controls = document.createElement("div");
  controls.className = "review";
  const select = document.createElement("select");
  select.ariaLabel = `Resultado de ${title}`;
  select.append(new Option("Pendiente", ""), ...Object.entries(STATUSES).map(([id, label]) => new Option(label, id)));
  select.value = entry.status ?? "";
  const note = document.createElement("textarea");
  Object.assign(note, { ariaLabel: `Notas de ${title}`, placeholder: "Notas", maxLength: 2_000, rows: 1 });
  note.value = entry.note ?? "";
  controls.append(select, note);
  controls.addEventListener("input", () => {
    const text = note.value.trim();
    onChange({ ...(isStatus(select.value) && { status: select.value }), ...(text && { note: text }) });
  });
  return controls;
}

/** Adds to a rendered report the controls of the manual criteria. They change `review`. */
export function addReview(root: ParentNode, result: Result, url: string, review: Review) {
  const progress = document.createElement("p");
  progress.className = "review-progress";
  const count = document.createElement("span");
  const clear = document.createElement("button");
  Object.assign(clear, { type: "button", className: "secondary-button", textContent: "Borrar revisión" });
  progress.append(count, clear);

  const audits = listManual(result).flatMap(({ id, title }) => {
    const audit = root.querySelector(`[id="${id}"]`);
    const details = audit?.querySelector("details");
    if (!audit || !details) return [];
    const badge = document.createElement("span");
    badge.className = "review-status";
    audit.querySelector(".lh-audit__title")?.after(badge);
    return [{ id, title, audit, details, badge }];
  });
  if (!audits[0]) return;
  audits[0].audit.before(progress);

  const update = () => {
    const done = audits.filter(({ id }) => review[id]?.status).length;
    count.textContent = `${done} de ${audits.length} revisados`;
    clear.hidden = !audits.some(({ id }) => review[id]);
    for (const { id, badge } of audits) {
      const status = review[id]?.status;
      badge.textContent = status ? STATUSES[status] : "";
      badge.dataset["status"] = status;
    }
  };
  const save = (id: string, entry: Entry) => {
    review[id] = entry;
    update();
    saveEntry(url, id, entry).catch(() => (count.textContent = "No se pudo guardar la revisión."));
  };
  const addControls = () => {
    for (const { id, title, details } of audits) {
      details.querySelector(".review")?.remove();
      details.append(createControls(title, review[id] ?? {}, (entry) => save(id, entry)));
    }
  };
  clear.addEventListener("click", () => {
    if (!confirm("¿Borrar los resultados y las notas de esta página?")) return;
    for (const { id } of audits) {
      save(id, {});
      delete review[id];
    }
    addControls();
    update();
  });
  addControls();
  update();
}

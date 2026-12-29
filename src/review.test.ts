// @vitest-environment jsdom
import type { Result } from "lighthouse";
import { beforeEach, expect, it, vi } from "vitest";
import { addReview, loadReview, type Review, reviewKey } from "./review";

const PAGE = "https://a.dev/panel?token=1#x";
const RESULT = {
  audits: {
    "wcag-2-4-3": { title: "2.4.3 Orden del foco", scoreDisplayMode: "manual" },
    "wcag-1-4-5": { title: "1.4.5 Imágenes de texto", scoreDisplayMode: "manual" },
    "wcag-1-4-3": { title: "1.4.3 Contraste", scoreDisplayMode: "binary" },
    "focus-traps": { title: "Otra", scoreDisplayMode: "manual" },
  },
} as unknown as Result;
let stored: Record<string, unknown>;
const set = vi.fn<(items: object) => Promise<void>>();
const $ = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const change = (id: string, tag: "select" | "textarea", value: string) => {
  const control = $<HTMLSelectElement>(`#${id} ${tag}`);
  control.value = value;
  control.dispatchEvent(new Event("input", { bubbles: true }));
};

beforeEach(() => {
  stored = {};
  set.mockReset().mockImplementation(async (items) => void Object.assign(stored, items));
  const get = async (key: string) => ({ [key]: structuredClone(stored[key]) });
  vi.stubGlobal("chrome", { storage: { local: { get, set, remove: async (key: string) => delete stored[key] } } });
  document.body.innerHTML = Object.keys(RESULT.audits)
    .map((id) => `<div id="${id}"><details><summary><span class="lh-audit__title"></span></summary></details></div>`)
    .join("");
});

it("uses one key for each page, without its parameters", () => {
  expect(reviewKey(PAGE)).toBe("review:https://a.dev/panel");
});

it("saves what a person decides and shows it", async () => {
  const review: Review = {};
  addReview(document, RESULT, PAGE, review);
  expect(document.querySelectorAll("select")).toHaveLength(2);
  expect($(".review-progress span").textContent).toBe("0 de 2 revisados");
  change("wcag-2-4-3", "select", "fail");
  change("wcag-2-4-3", "textarea", " Salta el menú ");
  change("wcag-1-4-5", "textarea", "Por mirar");
  expect($("#wcag-2-4-3 .review-status").textContent).toBe("Falla");
  expect($(".review-progress span").textContent).toBe("1 de 2 revisados");
  const expected = { "wcag-2-4-3": { status: "fail", note: "Salta el menú" }, "wcag-1-4-5": { note: "Por mirar" } };
  expect(review).toEqual(expected);
  await vi.waitFor(() => expect(stored[reviewKey(PAGE)]).toEqual(expected));
  expect(await loadReview("https://a.dev/panel")).toEqual(expected);
});

it("keeps what another report of the same page has saved", async () => {
  addReview(document, RESULT, PAGE, {});
  stored[reviewKey(PAGE)] = { "wcag-1-4-5": { status: "na" } };
  change("wcag-2-4-3", "select", "pass");
  await vi.waitFor(() =>
    expect(stored[reviewKey(PAGE)]).toEqual({ "wcag-1-4-5": { status: "na" }, "wcag-2-4-3": { status: "pass" } }),
  );
});

it("ignores stored values it does not know", async () => {
  stored[reviewKey(PAGE)] = { a: { status: "toString", note: 3 }, b: null, c: { status: "na", other: 1 } };
  expect(await loadReview(PAGE)).toEqual({ a: {}, b: {}, c: { status: "na" } });
});

it("clears the review only after asking", async () => {
  stored[reviewKey(PAGE)] = { "wcag-2-4-3": { status: "pass", note: "Bien" } };
  const review = await loadReview(PAGE);
  addReview(document, RESULT, PAGE, review);
  const confirm = vi.fn<() => boolean>().mockReturnValueOnce(false).mockReturnValueOnce(true);
  vi.stubGlobal("confirm", confirm);
  $(".review-progress button").click();
  expect($<HTMLTextAreaElement>("#wcag-2-4-3 textarea").value).toBe("Bien");
  $(".review-progress button").click();
  expect($<HTMLTextAreaElement>("#wcag-2-4-3 textarea").value).toBe("");
  expect(review).toEqual({});
  await vi.waitFor(() => expect(stored).toEqual({}));
});

it("says when it could not save", async () => {
  set.mockRejectedValue(new Error("QUOTA_BYTES quota exceeded"));
  addReview(document, RESULT, PAGE, {});
  change("wcag-2-4-3", "select", "pass");
  await vi.waitFor(() => expect($(".review-progress span").textContent).toContain("No se pudo guardar"));
});

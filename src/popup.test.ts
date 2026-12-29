// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from "vitest";
import html from "../index.html?raw";
import { initPopup } from "./popup";

const query = vi.fn<() => Promise<{ id?: number; url?: string }[]>>();
const sendMessage = vi.fn<(message: object) => Promise<{ started: boolean }>>();
const $ = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const submit = () => $("#options").dispatchEvent(new Event("submit", { cancelable: true }));

beforeEach(() => {
  localStorage.clear();
  query.mockReset().mockResolvedValue([{ id: 7, url: "https://a.dev/" }]);
  sendMessage.mockReset().mockResolvedValue({ started: true });
  vi.stubGlobal("chrome", { tabs: { query }, runtime: { sendMessage } });
  document.documentElement.innerHTML = html;
});

it("starts the audit with the chosen options, remembers them and closes", async () => {
  const close = vi.spyOn(window, "close").mockReturnValue();
  await initPopup();
  $('[value="desktop"]').click();
  $('[value="seo"]').click();
  submit();
  await vi.waitFor(() => expect(close).toHaveBeenCalled());
  const categories = ["performance", "accessibility", "best-practices", "geo", "wcag"];
  expect(sendMessage).toHaveBeenCalledWith({ tabId: 7, url: "https://a.dev/", device: "desktop", categories });

  document.documentElement.innerHTML = html;
  await initPopup();
  expect($<HTMLInputElement>('[value="desktop"]').checked).toBe(true);
  expect($<HTMLInputElement>('[value="seo"]').checked).toBe(false);
});

it("needs at least one category", async () => {
  await initPopup();
  for (const input of document.querySelectorAll<HTMLInputElement>('[name="category"]')) input.click();
  expect($<HTMLButtonElement>("#audit").disabled).toBe(true);
});

it("says when it cannot start", async () => {
  sendMessage.mockResolvedValueOnce({ started: false }).mockRejectedValueOnce(new Error("No receiver"));
  await initPopup();
  submit();
  await vi.waitFor(() => expect($("#status").textContent).toContain("Ya hay una auditoría"));
  submit();
  await vi.waitFor(() => expect($("#status").textContent).toContain("No se pudo empezar"));
});

it.each([undefined, "chrome://extensions/", "file:///a.html"])("does not audit %s", async (url) => {
  query.mockResolvedValue([{ id: 7, url }]);
  await initPopup();
  expect($("#status").textContent).toContain("no se puede auditar");
  expect($<HTMLButtonElement>("#audit").disabled).toBe(true);
});

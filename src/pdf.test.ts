// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from "vitest";
import { createPdf } from "./pdf";

const attach = vi.fn<() => Promise<void>>();
const detach = vi.fn<() => Promise<void>>();
const sendCommand = vi.fn<(target: object, method: string, params: object) => Promise<object>>();
const openIds = () => [...document.querySelectorAll("details[open]")].map(({ id }) => id);

beforeEach(() => {
  attach.mockReset().mockResolvedValue();
  detach.mockReset().mockResolvedValue();
  sendCommand.mockReset();
  vi.stubGlobal("requestAnimationFrame", (done: () => void) => setTimeout(done));
  vi.stubGlobal("chrome", { tabs: { getCurrent: async () => ({ id: 9 }) }, debugger: { attach, detach, sendCommand } });
  document.body.innerHTML = `<div id="report">
    <details id="problem"></details><details id="opened" open></details>
  </div>`;
});

it("prints its own tab with the problems open and leaves it as it was", async () => {
  let printed: string[] = [];
  sendCommand.mockImplementation(async (_, method) => {
    if (method === "Page.printToPDF") printed = openIds();
    return { data: btoa("%PDF") };
  });
  expect(new TextDecoder().decode(await createPdf())).toBe("%PDF");
  expect(attach).toHaveBeenCalledWith({ tabId: 9 }, "1.3");
  expect(printed).toEqual(["problem", "opened"]);
  expect(openIds()).toEqual(["opened"]);
  expect(detach).toHaveBeenCalledOnce();
});

it("restores the page when the user cancels", async () => {
  sendCommand.mockRejectedValue(new Error("Detached while handling command."));
  detach.mockRejectedValue(new Error("Debugger is not attached"));
  await expect(createPdf()).rejects.toThrow("Detached while");
  expect(openIds()).toEqual(["opened"]);
});

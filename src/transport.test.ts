import { beforeEach, expect, it, vi } from "vitest";
import { connectTab, DetachedError } from "./transport";

type Listener = (source: { tabId: number }, ...args: unknown[]) => void;
const events = new Set<Listener>();
const detaches = new Set<Listener>();
const sendCommand = vi.fn<(target: object, method: string, params?: object) => Promise<object>>();
const hub = (listeners: Set<Listener>) => ({
  addListener: (listener: Listener) => listeners.add(listener),
  removeListener: (listener: Listener) => listeners.delete(listener),
});
const emit = (method: string, params: object) => events.forEach((listener) => listener({ tabId: 7 }, method, params));

async function connect() {
  const { transport, detached } = await connectTab(7);
  const received: { id?: number; method: string; params?: object; result?: { data?: string; product?: string } }[] = [];
  transport.onmessage = (raw) => received.push(JSON.parse(raw));
  const send = async (id: number, method: string, params?: object) => {
    transport.send(JSON.stringify({ id, method, params }));
    await vi.waitFor(() => expect(received.some((message) => message.id === id)).toBe(true));
    return received.find((message) => message.id === id)!;
  };
  return { transport, detached, received, send };
}

beforeEach(() => {
  events.clear();
  detaches.clear();
  sendCommand
    .mockReset()
    .mockImplementation(async (_, method) => (method === "Runtime.evaluate" ? { result: { value: 1_000 } } : {}));
  vi.stubGlobal("navigator", { userAgent: "Mozilla/5.0 Chrome/159.0.0.0 Safari/537.36" });
  vi.stubGlobal("chrome", {
    debugger: {
      attach: async () => {},
      detach: async () => {},
      sendCommand,
      onEvent: hub(events),
      onDetach: hub(detaches),
    },
  });
});

it("gives Lighthouse a trace with the screenshots of the screencast", async () => {
  const { received, send } = await connect();
  await send(1, "Tracing.start", { categories: "loading", transferMode: "ReturnAsStream" });
  expect(sendCommand).toHaveBeenCalledWith(expect.anything(), "Tracing.start", {
    categories: "loading",
    transferMode: "ReportEvents",
  });

  emit("Page.screencastFrame", { data: "jpeg", metadata: { timestamp: 1.25 }, sessionId: 3 });
  const data = { isOutermostMainFrame: true, documentLoaderURL: "https://a.dev/" };
  emit("Tracing.dataCollected", {
    value: [{ name: "navigationStart", ts: 5_000, pid: 42, args: { frame: "F", data } }],
  });
  await send(2, "Tracing.end");
  emit("Tracing.tracingComplete", {});
  await vi.waitFor(() => expect(received.at(-1)?.params).toEqual({ stream: "trace" }));
  expect(received.map(({ method }) => method)).not.toContain("Page.screencastFrame");
  expect(sendCommand).toHaveBeenCalledWith(expect.anything(), "Page.screencastFrameAck", { sessionId: 3 });

  const { result } = await send(3, "IO.read", { handle: "trace" });
  const { traceEvents } = JSON.parse(result?.data ?? "") as { traceEvents: { name: string }[] };
  expect(traceEvents.map(({ name }) => name)).toEqual(expect.arrayContaining(["navigationStart", "Screenshot"]));
});

it("answers what extensions cannot ask and sends the rest", async () => {
  const { send } = await connect();
  expect((await send(1, "Browser.getVersion")).result?.product).toBe("Chrome/159.0.0.0");
  await send(2, "Animation.enable");
  expect(sendCommand).not.toHaveBeenCalled();
  await send(3, "Page.enable");
  expect(sendCommand.mock.lastCall?.[1]).toBe("Page.enable");
});

it("leaves no listener behind when it ends", async () => {
  const { transport } = await connect();
  expect(detaches.size).toBe(1);
  transport.close();
  expect(detaches.size).toBe(0);
});

it("reports that the user cancelled", async () => {
  const { transport, detached } = await connect();
  const onclose = vi.fn<() => void>();
  transport.onclose = onclose;
  detaches.forEach((listener) => listener({ tabId: 8 }, "canceled_by_user"));
  expect(onclose).not.toHaveBeenCalled();
  detaches.forEach((listener) => listener({ tabId: 7 }, "canceled_by_user"));
  await expect(detached).rejects.toBeInstanceOf(DetachedError);
  expect(onclose).toHaveBeenCalled();
});

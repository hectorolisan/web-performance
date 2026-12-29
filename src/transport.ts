import { type ConnectionTransport, ExtensionTransport } from "puppeteer-core/lib/puppeteer/puppeteer-core-browser.js";
import { completeTrace, type Frame, type TraceEvent } from "./trace";

interface Message {
  id?: number;
  sessionId?: string;
  method: string;
  params?: Record<string, unknown>;
}

const TRACE = "trace";

/** Puppeteer connection to a tab that fills in what chrome.debugger does not give to extensions. */
export async function connectTab(tabId: number) {
  const target = { tabId };
  const command = (method: string, params?: object) =>
    chrome.debugger.sendCommand(target, method, params as Record<string, unknown>);
  const tab = await ExtensionTransport.connectTab(tabId);

  let events: TraceEvent[] = [];
  let frames: Frame[] = [];
  let timeOrigin = 0;

  async function startTrace(message: Message) {
    events = [];
    frames = [];
    await command("Page.startScreencast", { format: "jpeg", quality: 50, maxWidth: 500, maxHeight: 500 });
    tab.send(JSON.stringify({ ...message, params: { ...message.params, transferMode: "ReportEvents" } }));
  }

  async function endTrace(raw: string) {
    await command("Page.stopScreencast");
    const { result } = (await command("Runtime.evaluate", { expression: "performance.timeOrigin" })) as {
      result: { value: number };
    };
    timeOrigin = result.value;
    tab.send(raw);
  }

  /** When the user cancels from the browser bar or closes the tab. */
  const { promise: detached, reject } = Promise.withResolvers<never>();
  // it can reject when nobody is waiting any more
  detached.catch(() => {});
  const onDetach = (source: chrome.debugger.Debuggee, reason: string) => {
    if (source.tabId !== tabId) return;
    chrome.debugger.onDetach.removeListener(onDetach);
    transport.onclose?.();
    reject(new DetachedError(reason));
  };
  chrome.debugger.onDetach.addListener(onDetach);

  const receive = (message: object) => transport.onmessage?.(JSON.stringify(message));

  const transport: ConnectionTransport = {
    close() {
      // it would keep the trace in memory
      chrome.debugger.onDetach.removeListener(onDetach);
      tab.close();
    },
    send(raw) {
      const message = JSON.parse(raw) as Message;
      const { id, sessionId, method, params } = message;
      const reply = (result: object) => setTimeout(() => receive({ id, sessionId, method, result }));
      const fail = (error: unknown) => receive({ id, sessionId, method, error: { message: String(error) } });

      if (method === "Tracing.start") startTrace(message).catch(fail);
      else if (method === "Tracing.end") endTrace(raw).catch(fail);
      else if (params?.["handle"] === TRACE) {
        const traceEvents = method === "IO.read" ? completeTrace(events, frames, timeOrigin) : [];
        reply({ data: JSON.stringify({ traceEvents }), eof: true });
      } else if (method.startsWith("Animation.")) {
        // not allowed, and only used for the names of the animations
        reply({});
      } else if (method === "Browser.getVersion") {
        const { userAgent } = navigator;
        const product = /Chrome\/[\d.]+/.exec(userAgent)?.[0] ?? "Chrome";
        reply({ protocolVersion: "1.3", product, revision: "", userAgent, jsVersion: "" });
      } else tab.send(raw);
    },
  };

  tab.onmessage = (raw) => {
    const { id, sessionId, method, params } = JSON.parse(raw) as Message;
    if (id === undefined && method === "Page.screencastFrame") {
      const {
        data,
        metadata,
        sessionId: frame,
      } = params as {
        data: string;
        metadata: { timestamp: number };
        sessionId: number;
      };
      frames.push({ data, timestamp: metadata.timestamp });
      command("Page.screencastFrameAck", { sessionId: frame }).catch(() => {});
    } else if (id === undefined && method === "Tracing.dataCollected") {
      for (const event of (params as { value: TraceEvent[] }).value) events.push(event);
    } else if (id === undefined && method === "Tracing.tracingComplete") {
      receive({ sessionId, method, params: { stream: TRACE } });
    } else transport.onmessage?.(raw);
  };

  return { transport, detached };
}

export class DetachedError extends Error {
  override name = "DetachedError";
}

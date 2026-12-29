import { expect, it } from "vitest";
import { completeTrace, type TraceEvent } from "./trace";

const event = (name: string, ts: number, data?: Record<string, unknown>): TraceEvent => ({
  name,
  ts,
  cat: "",
  ph: "I",
  pid: 42,
  tid: 7,
  args: { frame: "F1", data },
});
const navigation = (ts: number, documentLoaderURL: string) =>
  event("navigationStart", ts, { isOutermostMainFrame: true, documentLoaderURL });

it("adds the browser events before the navigation they describe", () => {
  const events = [
    event("thread_name", 0),
    event("RunTask", 1_000),
    navigation(2_000, ""),
    navigation(5_000, "https://a.dev/"),
  ];
  const trace = completeTrace(events, [], 1_000);
  const names = trace.map(({ name }) => name);
  expect(names.indexOf("TracingStartedInBrowser")).toBeLessThan(names.indexOf("RunTask"));
  expect(names.indexOf("FrameCommittedInBrowser")).toBeLessThan(names.lastIndexOf("navigationStart"));
  expect(trace.find(({ name }) => name === "FrameCommittedInBrowser")?.args.data).toMatchObject({
    frame: "F1",
    processId: 42,
    url: "https://a.dev/",
  });
});

it("moves the screenshots to the clock of the trace", () => {
  // the page was opened at 1.000 s, and the frame is from 250 ms later
  const trace = completeTrace([navigation(5_000, "https://a.dev/")], [{ data: "jpeg", timestamp: 1.25 }], 1_000);
  expect(trace.at(-1)).toMatchObject({ name: "Screenshot", ts: 255_000, args: { snapshot: "jpeg" } });
});

it("leaves alone a trace without navigation", () => {
  const events = [event("RunTask", 1)];
  expect(completeTrace(events, [{ data: "", timestamp: 1 }], 1)).toBe(events);
});

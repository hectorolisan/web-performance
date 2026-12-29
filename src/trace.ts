export interface TraceEvent {
  name: string;
  cat: string;
  ph: string;
  pid: number;
  tid: number;
  ts: number;
  id?: string;
  s?: string;
  args: { frame?: string; data?: Record<string, unknown>; [key: string]: unknown };
}

export interface Frame {
  /** JPEG in base64 */
  data: string;
  /** seconds since 1970 */
  timestamp: number;
}

const BROWSER = { pid: 1, tid: 1 };

/**
 * chrome.debugger only traces the process of the page. Lighthouse also needs events of the browser process: which frame
 * is the main one, and the screenshots. This adds them from the last navigation and the frames of a screencast.
 */
export function completeTrace(events: TraceEvent[], frames: Frame[], timeOrigin: number): TraceEvent[] {
  const navigation = events.findLast(
    ({ name, args }) =>
      name === "navigationStart" && args.data?.["isOutermostMainFrame"] && args.data["documentLoaderURL"],
  );
  if (!navigation) return events;

  const { pid, ts, args } = navigation;
  // the trace has its own clock: the navigation is the instant known in both
  const toTraceTime = (seconds: number) => Math.round(ts + (seconds * 1000 - timeOrigin) * 1000);
  const start = events.reduce((first, event) => (event.ts > 0 ? Math.min(first, event.ts) : first), ts);
  const frame = { frame: args.frame, isInPrimaryMainFrame: true, isOutermostMainFrame: true, name: "", processId: pid };
  const mark = { ...BROWSER, ph: "I", s: "t", cat: "disabled-by-default-devtools.timeline" };
  const metadata = { ...BROWSER, ph: "M", cat: "__metadata", ts: 0 };

  const added: TraceEvent[] = [
    { ...metadata, name: "process_name", args: { name: "Browser" } },
    { ...metadata, name: "thread_name", args: { name: "CrBrowserMain" } },
    {
      ...mark,
      name: "TracingStartedInBrowser",
      ts: start,
      args: { data: { frameTreeNodeId: 1, persistentIds: true, frames: [{ ...frame, url: "about:blank" }] } },
    },
    {
      ...mark,
      name: "FrameCommittedInBrowser",
      ts,
      args: { data: { ...frame, url: args.data?.["documentLoaderURL"] } },
    },
    ...frames.map(({ data, timestamp }, index) => ({
      ...BROWSER,
      ph: "O",
      cat: "disabled-by-default-devtools.screenshot",
      name: "Screenshot",
      id: "0x1",
      ts: toTraceTime(timestamp),
      args: {
        snapshot: data,
        source_id: 1,
        frame_sequence: index,
        expected_display_time: toTraceTime(timestamp),
      },
    })),
  ];
  return [...added, ...events].toSorted((a, b) => a.ts - b.ts);
}

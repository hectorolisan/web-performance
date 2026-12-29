import { Buffer } from "buffer/";

// Lighthouse expects these Node globals. This has to be imported before it.
Object.assign(globalThis, { Buffer, process: { browser: true, env: {}, platform: "", versions: {}, cwd: () => "/" } });

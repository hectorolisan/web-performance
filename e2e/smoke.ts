/** Audits a long page with the real extension in ./dist: bundling, CSP, chrome.debugger and storage cannot be mocked. */
import assert from "node:assert/strict";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import puppeteer, { type Browser } from "puppeteer-core";

// long, and with many failing elements: both have broken the export before
const item = `<p style="color:#bbb;height:120px">Texto <img src="/foto.png" width="50" height="50"></p>`;
const PAGE = `<!doctype html><html lang="es"><title>Página larga</title><h1>Hola</h1>${item.repeat(130)}</html>`;

const server = createServer(({ url }, response) => {
  const isPage = url?.startsWith("/?");
  response.writeHead(isPage ? 200 : 404, { "content-type": "text/html; charset=utf-8" }).end(isPage ? PAGE : "");
});
await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/?token=secreto`;
const folder = await mkdtemp(join(tmpdir(), "web-performance-"));

/** Waits for a download to end and reads it. */
async function readDownload(extension: string) {
  for (let i = 0; i < 100; i++) {
    const name = (await readdir(folder)).find((file) => file.endsWith(extension));
    if (name) return readFile(join(folder, name));
    await wait(200);
  }
  throw new Error(`No ${extension} was downloaded`);
}

async function smoke(browser: Browser) {
  const session = await browser.target().createCDPSession();
  await session.send("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: folder });
  const [page] = await browser.pages();
  await page!.goto(url);

  const worker = await (await browser.waitForTarget((target) => target.type() === "service_worker")).worker();
  await worker!.evaluate(() =>
    chrome.storage.session.set({ "report:old": { startedAt: 1, status: "done", result: "x".repeat(9.5 * 2 ** 20) } }),
  );

  const [extension] = (await browser.extensions()).values();
  await page!.triggerExtensionAction(extension!);
  const popup = await (await browser.waitForTarget((target) => target.url().endsWith("/index.html"))).asPage();
  await popup.waitForSelector("#audit:enabled");
  await popup.locator('.segment:has([value="desktop"])').click();
  // it closes the popup
  await popup.click("#audit").catch(() => {});

  const report = await (await browser.waitForTarget((target) => target.url().includes("/report.html"))).asPage();
  const errors: string[] = [];
  report.on("console", (message) => message.type() === "error" && errors.push(message.text()));
  report.on("pageerror", (error) => errors.push(String(error)));
  await report.waitForSelector("#report:not([hidden])", { timeout: 60_000 }).catch(async () => {
    throw new Error(`No report: ${await report.$eval("#status", ({ textContent }) => textContent)}`);
  });

  await report.click("#json");
  const json = String(await readDownload(".json"));
  const { categories, audits } = JSON.parse(json) as {
    categories: Record<string, { score: number | null }>;
    audits: Record<string, { errorMessage?: string }>;
  };
  const failures = Object.entries(audits).flatMap(([id, { errorMessage }]) =>
    errorMessage ? [`${id}: ${errorMessage}`] : [],
  );
  assert.deepEqual(Object.keys(categories), ["performance", "accessibility", "best-practices", "seo", "geo", "wcag"]);
  for (const [id, { score }] of Object.entries(categories))
    assert.notEqual(score, null, `${id} has no score\n${failures.join("\n")}`);
  assert.ok(!json.includes("secreto"), "the export has private data");

  // with everything, which is the heavy one
  await report.click("#redact");
  await report.click("#pdf");
  assert.equal(String((await readDownload(".pdf")).subarray(0, 5)), "%PDF-");
  assert.deepEqual(errors, []);
}

const executablePath = process.env["CHROME_PATH"];
const browser = await puppeteer.launch({
  ...(executablePath ? { executablePath } : { channel: "chrome" }),
  headless: false,
  pipe: true,
  enableExtensions: [resolve("dist")],
});
try {
  await smoke(browser);
  console.log("Smoke test passed");
} finally {
  await browser.close();
  server.close();
  await rm(folder, { recursive: true, force: true });
}

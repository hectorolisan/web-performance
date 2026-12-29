/** Prints this page as a light PDF with the problems open. Only the debugger can do it without the print dialog. */
export async function createPdf(): Promise<Uint8Array<ArrayBuffer>> {
  const tab = await chrome.tabs.getCurrent();
  const target = { tabId: tab?.id };
  const closed = document.querySelectorAll<HTMLDetailsElement>("#report details:not([open])");
  await chrome.debugger.attach(target, "1.3");
  try {
    const features = [{ name: "prefers-color-scheme", value: "light" }];
    await chrome.debugger.sendCommand(target, "Emulation.setEmulatedMedia", { media: "print", features });
    for (const details of closed) details.open = true;
    // the report changes its theme in the next frame
    await new Promise(requestAnimationFrame);
    const { data } = (await chrome.debugger.sendCommand(target, "Page.printToPDF", {
      printBackground: true,
      preferCSSPageSize: true,
      generateTaggedPDF: true,
      generateDocumentOutline: true,
    })) as { data: string };
    return Uint8Array.fromBase64(data);
  } finally {
    for (const details of closed) details.open = false;
    // it also ends the emulation. If the user cancelled, it is already detached
    await chrome.debugger.detach(target).catch(() => {});
  }
}

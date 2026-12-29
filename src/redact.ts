import type { Result } from "lighthouse";

const HIDDEN = "…";
/** Attributes that say what an element is. The rest can hold what a person wrote or reads. */
const SAFE_ATTRIBUTE =
  /^(class|id|name|role|type|style|lang|dir|rel|target|width|height|tabindex|loading|decoding|href|src|srcset|action|poster|aria-(?!label$|description$|placeholder$|valuetext$|roledescription$).+)$/i;

/** Without credentials, query and fragment of the URLs, emails and session tokens (JWT). */
function cleanText(text: string) {
  return text.replace(/[^\s"'`<>()]+/g, (word) => {
    let safe = word;
    if (safe.includes("/")) {
      const end = safe.search(/[?#]/);
      if (end >= 0) safe = `${safe.slice(0, end)}?${HIDDEN}`;
      safe = safe.replace(/\/\/[^/@]*@/, "//");
    }
    if (safe.includes("@")) safe = safe.replace(/[^/:=&,;]+@[^/:=&,;]+/g, `${HIDDEN}@${HIDDEN}`);
    return safe.replace(/eyJ[\w-]+\.[\w-]+\.[\w-]*/g, HIDDEN);
  });
}

const cleanSnippet = (html: string) =>
  html.replace(/(\s)([^\s"=<>]+)="([^"]*)"/g, (_, space: string, name: string, value: string) => {
    return `${space}${name}="${SAFE_ATTRIBUTE.test(name) ? cleanText(value) : HIDDEN}"`;
  });

function clean(value: unknown, key = ""): unknown {
  if (typeof value === "string") {
    if (key === "selector" || key === "path") return value;
    return key === "snippet" ? cleanSnippet(value) : cleanText(value);
  }
  if (Array.isArray(value)) return value.map((item) => clean(item, key));
  if (typeof value !== "object" || value === null) return value;
  const copy = Object.fromEntries(Object.entries(value).map(([name, item]) => [name, clean(item, name)]));
  // the label of an element is its text
  if ("nodeLabel" in copy) copy["nodeLabel"] = copy["selector"] ?? "";
  return copy;
}

/** Fields with free text of the page, where nothing tells what is private. */
const FREE_TEXT: Record<string, string> = { "errors-in-console": "description", "geo-structured-data": "source" };
const SCREENSHOTS = ["final-screenshot", "screenshot-thumbnails"];

/**
 * Copy of a result to share it: no screenshots, no text of the page and no parameters in the URLs. The host and the path
 * stay, so an identifier in a path is still there.
 */
export function redact(result: Result): Result {
  const { requestedUrl, mainDocumentUrl, finalUrl, finalDisplayedUrl, runWarnings, runtimeError, entities, i18n } =
    result;
  const audits = Object.entries(result.audits).map(([id, audit]) => {
    const { title, description, details, ...rest } = audit;
    const copy = { ...(clean(rest) as typeof rest), title, description };
    if (!details || SCREENSHOTS.includes(id)) return [id, copy];
    const cleaned = clean(details) as { items?: Record<string, unknown>[] };
    const field = FREE_TEXT[id];
    if (field) for (const item of cleaned.items ?? []) item[field] = HIDDEN;
    return [id, { ...copy, details: cleaned }];
  });
  return {
    ...result,
    ...(clean({
      requestedUrl,
      mainDocumentUrl,
      finalUrl,
      finalDisplayedUrl,
      runWarnings,
      runtimeError,
      entities,
    }) as object),
    audits: Object.fromEntries(audits) as Result["audits"],
    // it repeats the values of the texts
    i18n: { rendererFormattedStrings: i18n.rendererFormattedStrings },
    fullPageScreenshot: null,
  };
}

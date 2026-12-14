import type { LocalizedText } from "@fxi/story";
import type { WidgetContext } from "./registry";

/** One logo: a file under the content root, its name and its site. */
export interface LogoItem {
  src: string;
  alt: LocalizedText;
  href: string;
  /**
   * Height relative to the row, 1 by default: evens out the visual weight
   * of logos with small text.
   */
  scale?: number;
}

export interface LogosConfig {
  items: LogoItem[];
  /** Name of the row, read by screen readers. */
  label: LocalizedText;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isText = (value: unknown): value is LocalizedText =>
  isRecord(value) && Object.values(value).every((v) => typeof v === "string");

/** Validate a logos config; throws on the first problem, with its path. */
export function parseLogosConfig(value: unknown): LogosConfig {
  const fail = (path: string, what: string): never => {
    throw new Error(`logos config: ${path} ${what}`);
  };
  if (!isRecord(value) || !Array.isArray(value.items)) {
    return fail("items", "must be a list");
  }
  if (!isText(value.label)) {
    fail("label", "must be a localized text");
  }
  value.items.forEach((item: unknown, i) => {
    const path = `items[${i}]`;
    if (!isRecord(item)) {
      return fail(path, "must be an object");
    }
    // Relative, without `..`: a scheme or a parent would leave the content.
    if (
      typeof item.src !== "string" ||
      !/^\w[\w-]*(\/\w[\w.-]*)*$/.test(item.src)
    ) {
      fail(`${path}.src`, "must be a path under the content root");
    }
    if (!isText(item.alt)) {
      fail(`${path}.alt`, "must be a localized text");
    }
    if (typeof item.href !== "string" || !/^https:\/\//.test(item.href)) {
      fail(`${path}.href`, "must be an https url");
    }
    if (
      item.scale !== undefined &&
      !(typeof item.scale === "number" && item.scale > 0 && item.scale <= 2)
    ) {
      fail(`${path}.scale`, "must be a number in (0, 2]");
    }
  });
  return value as unknown as LogosConfig;
}

/** A row of linked logos: partners, under the text of a step. */
export function logos(host: HTMLElement, context: WidgetContext) {
  const { doc, t, contentUrl } = context;
  const config = parseLogosConfig(context.config);
  const list = doc.createElement("ul");
  list.className = "zs-logos";
  list.setAttribute("aria-label", t.text(config.label));
  for (const item of config.items) {
    const li = doc.createElement("li");
    const a = doc.createElement("a");
    a.href = item.href;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    const img = doc.createElement("img");
    img.src = new URL(item.src, contentUrl).href;
    img.alt = t.text(item.alt);
    if (item.scale) {
      img.style.setProperty("--zs-logo-scale", String(item.scale));
    }
    a.append(img);
    li.append(a);
    list.append(li);
  }
  host.append(list);
  return () => list.remove();
}

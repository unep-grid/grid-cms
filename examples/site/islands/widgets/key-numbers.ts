import type { LocalizedText } from "@fxi/story";
import { formatDate, renderChart } from "./chart";
import { SERIES, type Indicator } from "./series";
import type { WidgetContext } from "./registry";

/** One key number: where its series lives and how to tell it. */
export interface KeyNumberItem {
  /** Reader of the CSV, a key of `SERIES`. */
  series: string;
  csv: string;
  label: LocalizedText;
  unit: LocalizedText;
  digits: number;
  /** Show the sign: anomalies and changes. */
  signed?: boolean;
  /** First year drawn on the card; the dialog draws the whole series. */
  from?: number;
  /** What the value is, in a few words: shown under the card chart. */
  basis: LocalizedText;
  /** Method, reference period and caveats: shown in the dialog. */
  description: LocalizedText;
  source: { label: LocalizedText; url: string };
  /** The full interactive chart on graphs.unepgrid.ch. */
  more?: string;
}

export interface KeyNumbersConfig {
  items: KeyNumberItem[];
  labels: Record<"close" | "source" | "more" | "open", LocalizedText>;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isText = (value: unknown): value is LocalizedText =>
  isRecord(value) && Object.values(value).every((v) => typeof v === "string");

const isUrl = (value: unknown): value is string =>
  typeof value === "string" && /^https:\/\//.test(value);

/** Validate a key-numbers config; throws on the first problem, with its path. */
export function parseKeyNumbersConfig(value: unknown): KeyNumbersConfig {
  const fail = (path: string, what: string): never => {
    throw new Error(`key-numbers config: ${path} ${what}`);
  };
  if (!isRecord(value) || !Array.isArray(value.items)) {
    return fail("items", "must be a list");
  }
  const labels = value.labels;
  if (!isRecord(labels)) {
    return fail("labels", "must be an object");
  }
  for (const key of ["close", "source", "more", "open"]) {
    if (!isText(labels[key])) {
      fail(`labels.${key}`, "must be a localized text");
    }
  }
  value.items.forEach((item: unknown, i) => {
    const path = `items[${i}]`;
    if (!isRecord(item)) {
      return fail(path, "must be an object");
    }
    if (typeof item.series !== "string" || !(item.series in SERIES)) {
      fail(
        `${path}.series`,
        `must be one of ${Object.keys(SERIES).join(", ")}`,
      );
    }
    if (!isUrl(item.csv)) {
      fail(`${path}.csv`, "must be an https url");
    }
    for (const key of ["label", "unit", "basis", "description"]) {
      if (!isText(item[key])) {
        fail(`${path}.${key}`, "must be a localized text");
      }
    }
    if (typeof item.digits !== "number") {
      fail(`${path}.digits`, "must be a number");
    }
    if (item.from !== undefined && typeof item.from !== "number") {
      fail(`${path}.from`, "must be a year");
    }
    const source = item.source;
    if (!isRecord(source) || !isText(source.label) || !isUrl(source.url)) {
      fail(`${path}.source`, "needs a label and an https url");
    }
    if (item.more !== undefined && !isUrl(item.more)) {
      fail(`${path}.more`, "must be an https url");
    }
  });
  return value as unknown as KeyNumbersConfig;
}

function numberFormat(item: KeyNumberItem, locale: string) {
  return new Intl.NumberFormat(locale, {
    minimumFractionDigits: item.digits,
    maximumFractionDigits: item.digits,
    signDisplay: item.signed ? "exceptZero" : "auto",
  });
}

async function load(
  item: KeyNumberItem,
  signal: AbortSignal,
): Promise<Indicator> {
  const response = await fetch(item.csv, { signal });
  if (!response.ok) {
    throw new Error(`${item.csv}: HTTP ${response.status}`);
  }
  return SERIES[item.series](await response.text());
}

function node<K extends keyof HTMLElementTagNameMap>(
  doc: Document,
  tag: K,
  className: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const el = doc.createElement(tag);
  el.className = className;
  if (text !== undefined) {
    el.textContent = text;
  }
  return el;
}

function link(doc: Document, href: string, text: string): HTMLAnchorElement {
  const a = doc.createElement("a");
  a.href = href;
  a.target = "_blank";
  a.rel = "noopener noreferrer";
  a.textContent = text;
  return a;
}

/**
 * A strip of key numbers, each a card with its value, a small chart and
 * what the value is; a click opens the whole series in a dialog. Cards
 * load on their own; one that fails stays hidden.
 */
export function keyNumbers(host: HTMLElement, context: WidgetContext) {
  const { doc, t, signal } = context;
  const config = parseKeyNumbersConfig(context.config);
  const locale = t.locale;
  const list = node(doc, "ul", "zs-numbers");
  host.append(list);

  const dialog = node(doc, "dialog", "zs-dialog");
  context.overlay.append(dialog);
  let closeChart: (() => void) | undefined;
  dialog.addEventListener("close", () => {
    closeChart?.();
    closeChart = undefined;
  });
  // A click on the backdrop lands on the dialog itself.
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) {
      dialog.close();
    }
  });

  const open = (item: KeyNumberItem, data: Indicator) => {
    const format = numberFormat(item, locale);
    const unit = t.text(item.unit);
    const close = node(doc, "button", "zs-dialog-close", "×");
    close.type = "button";
    close.setAttribute("aria-label", t.text(config.labels.close));
    close.addEventListener("click", () => dialog.close());
    const title = node(doc, "h2", "zs-dialog-title", t.text(item.label));
    title.id = `zs-dialog-${item.series}`;
    dialog.setAttribute("aria-labelledby", title.id);
    const value = node(doc, "p", "zs-dialog-value");
    value.append(
      node(doc, "strong", "", format.format(data.value.y)),
      ` ${unit} · ${formatDate(data.value.x, data.step, locale)}`,
    );
    const chart = node(doc, "div", "zs-dialog-chart");
    const text = node(doc, "p", "zs-dialog-text", t.text(item.description));
    const links = node(doc, "p", "zs-dialog-links");
    links.append(
      `${t.text(config.labels.source)} `,
      link(doc, item.source.url, t.text(item.source.label)),
    );
    if (item.more) {
      links.append(" · ", link(doc, item.more, t.text(config.labels.more)));
    }
    dialog.replaceChildren(close, title, value, chart, text, links);
    dialog.showModal();

    const axis = numberFormat(
      { ...item, digits: Math.max(0, item.digits - 1) },
      locale,
    );
    const draw = () => {
      const width = Math.max(240, chart.clientWidth);
      const height = Math.round(Math.min(360, Math.max(200, width * 0.45)));
      chart.replaceChildren(
        renderChart(doc, data, -Infinity, {
          width,
          height,
          axes: true,
          locale,
          format: (v) => axis.format(v),
          label: `${t.text(item.label)}, ${t.text(item.basis)}`,
        }),
      );
    };
    draw();
    const resize = new ResizeObserver(draw);
    resize.observe(chart);
    closeChart = () => resize.disconnect();
  };

  config.items.forEach((item, i) => {
    const li = node(doc, "li", "zs-number is-loading");
    li.style.setProperty("--i", String(i));
    const card = node(doc, "button", "zs-number-card");
    card.type = "button";
    card.disabled = true;
    const label = node(doc, "span", "zs-number-label", t.text(item.label));
    const value = node(doc, "span", "zs-number-value", "–");
    const spark = node(doc, "span", "zs-number-spark");
    const basis = node(doc, "span", "zs-number-basis", t.text(item.basis));
    card.append(label, value, spark, basis);
    li.append(card);
    list.append(li);

    load(item, signal)
      .then((data) => {
        if (signal.aborted) {
          return;
        }
        const format = numberFormat(item, locale);
        const unit = node(doc, "span", "zs-number-unit", t.text(item.unit));
        value.replaceChildren(format.format(data.value.y), " ", unit);
        const from =
          item.from === undefined ? -Infinity : Date.UTC(item.from, 0, 1);
        spark.replaceChildren(
          renderChart(doc, data, from, {
            width: 160,
            height: 40,
            axes: false,
            locale,
            format: (v) => format.format(v),
            label: "",
          }),
        );
        spark.firstElementChild?.setAttribute("aria-hidden", "true");
        basis.textContent = `${formatDate(data.value.x, data.step, locale)} · ${t.text(item.basis)}`;
        card.setAttribute(
          "aria-label",
          `${t.text(item.label)}: ${format.format(data.value.y)} ${t.text(item.unit)}, ${basis.textContent}. ${t.text(config.labels.open)}`,
        );
        card.disabled = false;
        card.addEventListener("click", () => open(item, data));
        li.classList.remove("is-loading");
      })
      .catch((error: unknown) => {
        if (!signal.aborted) {
          console.error(error);
          li.remove();
        }
      });
  });

  return () => {
    dialog.close();
    dialog.remove();
    list.remove();
  };
}

import { scaleLinear } from "d3-scale";
import { line } from "d3-shape";
import type { LocalizedText } from "@fxi/story";
import { isContentPath } from "../content-path";
import { signed } from "./nino-chart";
import type { WidgetContext, WidgetInstance } from "./registry";

/**
 * Niño 3.4 at 5 m through the year each strong El Niño developed, from the
 * field the comparison maps play (GODAS): past events as quiet lines, the
 * current one in the accent. The months the maps play are shaded, and a
 * cursor follows the playhead's month. Data from scripts/build-nino-events.py.
 */

export interface NinoEventsData {
  units: string;
  events: {
    year: number;
    label: string;
    current: boolean;
    points: { month: number; value: number }[];
  }[];
}

const TEXTS = ["title", "note", "description"] as const;

export interface NinoEventsConfig {
  /** JSON file under the content root. */
  data: string;
  /** Months the maps play, 1–12, shaded. */
  window?: [number, number];
  text: Record<(typeof TEXTS)[number], LocalizedText>;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isText = (value: unknown): value is LocalizedText =>
  isRecord(value) &&
  Object.keys(value).length > 0 &&
  Object.values(value).every((v) => typeof v === "string");

const isMonth = (value: unknown): value is number =>
  Number.isInteger(value) && (value as number) >= 1 && (value as number) <= 12;

/** Validate a nino-events config; throws on the first problem, with its path. */
export function parseNinoEventsConfig(value: unknown): NinoEventsConfig {
  const fail = (path: string, what: string): never => {
    throw new Error(`nino-events config: ${path} ${what}`);
  };
  if (!isRecord(value)) {
    return fail("", "must be an object");
  }
  if (!isContentPath(value.data)) {
    fail("data", "must be a path under the content root");
  }
  if (
    value.window !== undefined &&
    !(
      Array.isArray(value.window) &&
      value.window.length === 2 &&
      value.window.every(isMonth) &&
      value.window[0] <= value.window[1]
    )
  ) {
    fail("window", "must be two months, 1–12, in order");
  }
  if (!isRecord(value.text)) {
    return fail("text", "must be an object");
  }
  for (const key of TEXTS) {
    if (!isText(value.text[key])) {
      fail(`text.${key}`, "must be a localized text");
    }
  }
  return value as unknown as NinoEventsConfig;
}

/** Month of the year of `ms` as a fraction: 1 on 1 January, 12 on 1 December. */
export function monthOfYear(ms: number): number {
  const date = new Date(ms);
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth();
  const start = Date.UTC(year, month, 1);
  const next = Date.UTC(year, month + 1, 1);
  return month + 1 + (ms - start) / (next - start);
}

const WIDTH = 520;
const HEIGHT = 200;
const M = { top: 14, right: 70, bottom: 22, left: 30 };
const EASE = "cubic-bezier(.16,1,.3,1)";
const SVG_NS = "http://www.w3.org/2000/svg";

function svg<K extends keyof SVGElementTagNameMap>(
  doc: Document,
  tag: K,
  attributes: Record<string, string | number> = {},
): SVGElementTagNameMap[K] {
  const node = doc.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attributes)) {
    node.setAttribute(key, String(value));
  }
  return node;
}

/** End labels kept apart vertically, in the order of their values. */
function spread(ys: number[], gap: number): number[] {
  const order = ys.map((y, i) => [y, i]).sort((a, b) => a[0] - b[0]);
  const placed: number[] = [];
  for (const [y] of order) {
    const prev = placed[placed.length - 1];
    placed.push(prev === undefined ? y : Math.max(y, prev + gap));
  }
  const out = new Array<number>(ys.length);
  order.forEach(([, i], k) => (out[i] = placed[k]));
  return out;
}

export function ninoEvents(
  host: HTMLElement,
  context: WidgetContext,
): WidgetInstance {
  const { doc, t, signal } = context;
  const config = parseNinoEventsConfig(context.config);
  const win = doc.defaultView!;
  const reduced = win.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const monthName = new Intl.DateTimeFormat(t.locale, {
    month: "narrow",
    timeZone: "UTC",
  });
  host.classList.add("zs-events");

  let drawn: {
    lines: SVGPathElement[];
    marks: SVGElement[];
    cursor: SVGLineElement;
    x: (month: number) => number;
  } | null = null;
  let active = false;

  const enter = () => {
    active = true;
    if (!drawn || reduced) {
      return;
    }
    drawn.lines.forEach((p, i) => {
      const length = p.getTotalLength?.() ?? 0;
      p.style.strokeDasharray = `${length}`;
      p.animate([{ strokeDashoffset: length }, { strokeDashoffset: 0 }], {
        duration: 1800,
        delay: 300 + i * 140,
        easing: EASE,
        fill: "backwards",
      }).onfinish = () => (p.style.strokeDasharray = "");
    });
    for (const node of drawn.marks) {
      node.animate([{ opacity: 0 }, { opacity: 1 }], {
        duration: 600,
        delay: 1600,
        fill: "backwards",
      });
    }
  };

  const draw = (data: NinoEventsData) => {
    const values = data.events.flatMap((e) => e.points.map((p) => p.value));
    const low = Math.min(-1, Math.floor(Math.min(...values)));
    const high = Math.max(3, Math.ceil(Math.max(...values) * 2) / 2);
    const x = scaleLinear()
      .domain([1, 12])
      .range([M.left, WIDTH - M.right]);
    const y = scaleLinear()
      .domain([low, high])
      .range([HEIGHT - M.bottom, M.top]);
    const path = line<{ month: number; value: number }>()
      .x((p) => x(p.month))
      .y((p) => y(p.value));
    const current =
      data.events.find((e) => e.current) ?? data.events[data.events.length - 1];
    const last = current.points[current.points.length - 1];

    const root = svg(doc, "svg", {
      viewBox: `0 0 ${WIDTH} ${HEIGHT}`,
      role: "img",
      "aria-label": t
        .text(config.text.description)
        .replace("{value}", signed(last.value, 1, t.locale)),
    });

    const grid = svg(doc, "g", { class: "zs-events-grid" });
    if (config.window) {
      const [from, to] = config.window;
      grid.append(
        svg(doc, "rect", {
          class: "zs-events-window",
          x: x(from),
          y: M.top,
          width: x(to) - x(from),
          height: HEIGHT - M.top - M.bottom,
        }),
      );
    }
    for (let v = Math.ceil(low); v <= high; v++) {
      grid.append(
        svg(doc, "line", {
          class: v === 0 ? "zs-events-zero" : "",
          x1: M.left,
          x2: WIDTH - M.right,
          y1: y(v),
          y2: y(v),
        }),
      );
      const tick = svg(doc, "text", {
        class: "zs-events-y",
        x: M.left - 6,
        y: y(v) + 3,
      });
      tick.textContent = v === 0 ? "0" : signed(v, 0, t.locale);
      grid.append(tick);
    }
    for (let m = 1; m <= 12; m++) {
      const tick = svg(doc, "text", {
        class: "zs-events-x",
        x: x(m),
        y: HEIGHT - 6,
      });
      tick.textContent = monthName.format(new Date(Date.UTC(2001, m - 1, 1)));
      grid.append(tick);
    }
    root.append(grid);

    // Past events first, the current one on top.
    const ordered = [...data.events.filter((e) => e !== current), current];
    const series = svg(doc, "g", { class: "zs-events-series" });
    const lines = ordered.map((event) =>
      svg(doc, "path", {
        class: event === current ? "is-current" : "is-past",
        d: path(event.points) ?? "",
      }),
    );
    series.append(...lines);
    root.append(series);

    // Year labels at each line's end, kept apart.
    const ends = ordered.map((e) => e.points[e.points.length - 1]);
    const labelYs = spread(
      ends.map((p) => y(p.value) + 3),
      11,
    );
    const labels = svg(doc, "g", { class: "zs-events-labels" });
    ordered.forEach((event, i) => {
      const end = ends[i];
      const label = svg(doc, "text", {
        class: event === current ? "is-current" : "is-past",
        x: x(end.month) + 6,
        y: labelYs[i],
      });
      label.textContent =
        event === current
          ? `${event.label} ${signed(end.value, 1, t.locale)} °C`
          : event.label;
      labels.append(label);
    });
    const dot = svg(doc, "circle", {
      class: "zs-events-dot",
      cx: x(last.month),
      cy: y(last.value),
      r: 3.5,
    });
    root.append(labels, dot);

    const cursor = svg(doc, "line", {
      class: "zs-events-cursor",
      y1: M.top,
      y2: HEIGHT - M.bottom,
    });
    root.append(cursor);

    const title = doc.createElement("p");
    title.className = "zs-events-title";
    title.textContent = t.text(config.text.title);
    const note = doc.createElement("p");
    note.className = "zs-events-note";
    note.textContent = t.text(config.text.note);
    host.replaceChildren(title, root, note);

    drawn = { lines, marks: [labels, dot], cursor, x };
    if (active) {
      enter();
    }
  };

  fetch(new URL(config.data, context.contentUrl), { signal })
    .then((response) => {
      if (!response.ok) {
        throw new Error(`${config.data}: HTTP ${response.status}`);
      }
      return response.json() as Promise<NinoEventsData>;
    })
    .then((data) => {
      if (!signal.aborted) {
        draw(data);
      }
    })
    .catch((error: unknown) => {
      if (!signal.aborted) {
        console.error(error);
        host.remove();
      }
    });

  return {
    enter,
    leave() {
      active = false;
    },
    time(ms) {
      if (!drawn) {
        return;
      }
      const month = monthOfYear(ms);
      const visible = month >= 1 && month <= 12;
      drawn.cursor.style.opacity = visible ? "1" : "0";
      const at = String(drawn.x(Math.min(12, month)));
      drawn.cursor.setAttribute("x1", at);
      drawn.cursor.setAttribute("x2", at);
    },
  };
}

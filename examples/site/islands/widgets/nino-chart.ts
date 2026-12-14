import { scaleLinear, scaleUtc } from "d3-scale";
import { line } from "d3-shape";
import type { LocalizedText } from "@fxi/story";
import { isContentPath } from "../content-path";
import type { WidgetContext, WidgetInstance } from "./registry";

/**
 * Niño 3.4 through 2026, under the El Niño text: NOAA's weekly OISST index
 * as the reference, the Copernicus daily mean of the field on the sphere
 * beside it (its forecast days dashed), reference levels and the strongest
 * past week. A cursor follows the sphere's playhead. Adapted from the El
 * Niño story; its data file comes from that story's `scripts/data/nino.py`.
 */

interface Point {
  time: string;
  value: number;
}

export interface NinoData {
  weekly: { points: { time: string; nino34: number }[] };
  pastEvents: { event: string; weekly: Point }[];
  copernicus: {
    analysisUntil: string;
    points: { time: string; value: number | null }[];
  } | null;
}

/** Words of the chart; `{value}` and `{event}` are filled in. */
const TEXTS = [
  "reference",
  "peak",
  "weekly",
  "daily",
  "forecast",
  "note",
  "description",
] as const;

export interface NinoChartConfig {
  /** JSON file under the content root. */
  data: string;
  /** First day shown, ISO date. */
  from?: string;
  text: Record<(typeof TEXTS)[number], LocalizedText>;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isText = (value: unknown): value is LocalizedText =>
  isRecord(value) &&
  Object.keys(value).length > 0 &&
  Object.values(value).every((v) => typeof v === "string");

/** Validate a nino-chart config; throws on the first problem, with its path. */
export function parseNinoChartConfig(value: unknown): NinoChartConfig {
  const fail = (path: string, what: string): never => {
    throw new Error(`nino-chart config: ${path} ${what}`);
  };
  if (!isRecord(value)) {
    return fail("", "must be an object");
  }
  if (!isContentPath(value.data)) {
    fail("data", "must be a path under the content root");
  }
  if (
    value.from !== undefined &&
    !(typeof value.from === "string" && Number.isFinite(Date.parse(value.from)))
  ) {
    fail("from", "must be a date");
  }
  if (!isRecord(value.text)) {
    return fail("text", "must be an object");
  }
  for (const key of TEXTS) {
    if (!isText(value.text[key])) {
      fail(`text.${key}`, "must be a localized text");
    }
  }
  return value as unknown as NinoChartConfig;
}

const WIDTH = 560;
const HEIGHT = 250;
const M = { top: 18, right: 64, bottom: 26, left: 34 };
/** Numeric reference levels for the plotted anomalies, °C. */
const REFERENCE_LEVELS = [0.5, 1.5, 2.0];
const EASE = "cubic-bezier(.16,1,.3,1)";
const SVG_NS = "http://www.w3.org/2000/svg";

const date = (iso: string) => new Date(`${iso.slice(0, 10)}T00:00:00Z`);

/** A signed number in the locale, with a true minus sign: +3,4 in French. */
export function signed(value: number, digits = 1, locale = "en"): string {
  const text = new Intl.NumberFormat(locale, {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(Math.abs(value));
  return value < 0 ? `−${text}` : `+${text}`;
}

const fill = (template: string, values: Record<string, string>) =>
  template.replace(/\{(\w+)\}/g, (_, key: string) => values[key] ?? "");

/** The strongest past week among the events of the data. */
export function strongestWeek(data: NinoData) {
  return data.pastEvents.reduce((best, event) =>
    event.weekly.value > best.weekly.value ? event : best,
  );
}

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

export function ninoChart(
  host: HTMLElement,
  context: WidgetContext,
): WidgetInstance {
  const { doc, t, signal } = context;
  const config = parseNinoChartConfig(context.config);
  const win = doc.defaultView!;
  const reduced = win.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const text = (key: (typeof TEXTS)[number], values = {}) =>
    fill(t.text(config.text[key]), values);
  const month = new Intl.DateTimeFormat(t.locale, {
    month: "short",
    timeZone: "UTC",
  });
  host.classList.add("zs-nino");

  let drawn: {
    lines: SVGPathElement[];
    marks: SVGGElement[];
    cursor: SVGLineElement;
    x: (at: Date) => number;
    span: [number, number];
  } | null = null;
  let active = false;
  let timers: number[] = [];

  const enter = () => {
    active = true;
    if (!drawn || reduced) {
      return;
    }
    timers.forEach((timer) => win.clearTimeout(timer));
    timers = [];
    drawn.lines.forEach((p, i) => {
      const length = p.getTotalLength?.() ?? 0;
      p.style.strokeDasharray = `${length}`;
      p.animate([{ strokeDashoffset: length }, { strokeDashoffset: 0 }], {
        duration: 2200,
        delay: 200 + i * 180,
        easing: EASE,
        fill: "backwards",
      });
      // Dash patterns restore once the draw-in ends.
      timers.push(
        win.setTimeout(() => (p.style.strokeDasharray = ""), 2400 + i * 180),
      );
    });
    for (const node of drawn.marks) {
      node.animate([{ opacity: 0 }, { opacity: 1 }], {
        duration: 600,
        delay: 2000,
        fill: "backwards",
      });
    }
  };

  const draw = (data: NinoData) => {
    const from = config.from ?? "2026-01-01";
    const weekly: Point[] = data.weekly.points
      .filter((p) => p.time >= from)
      .map((p) => ({ time: p.time, value: p.nino34 }));
    const daily = (data.copernicus?.points ?? []).filter(
      (p): p is Point => p.value !== null && p.time >= from,
    );
    const until = data.copernicus?.analysisUntil ?? "9999";
    const analysis = daily.filter((p) => p.time <= until);
    const forecast = daily.filter((p) => p.time >= until);
    const last = weekly[weekly.length - 1];

    const x = scaleUtc()
      .domain([date(from), date(daily[daily.length - 1]?.time ?? last.time)])
      .range([M.left, WIDTH - M.right]);
    // From the lowest whole degree reached (never above 0) to +4 °C.
    const low = Math.min(
      0,
      Math.floor(
        Math.min(...weekly.map((p) => p.value), ...daily.map((p) => p.value)),
      ),
    );
    const y = scaleLinear()
      .domain([low, 4])
      .range([HEIGHT - M.bottom, M.top]);
    const path = line<Point>()
      .x((p) => x(date(p.time)))
      .y((p) => y(p.value));

    const root = svg(doc, "svg", {
      viewBox: `0 0 ${WIDTH} ${HEIGHT}`,
      role: "img",
      "aria-label": text("description", {
        value: signed(last.value, 1, t.locale),
      }),
    });

    // Reference lines do not classify daily or weekly values as events.
    const grid = svg(doc, "g", { class: "zs-nino-grid" });
    for (const value of REFERENCE_LEVELS) {
      grid.append(
        svg(doc, "line", {
          x1: M.left,
          x2: WIDTH - M.right,
          y1: y(value),
          y2: y(value),
        }),
      );
      const label = svg(doc, "text", { x: M.left + 4, y: y(value) - 4 });
      label.textContent = text("reference", {
        value: signed(value, 1, t.locale),
      });
      grid.append(label);
    }
    grid.append(
      svg(doc, "line", {
        class: "zs-nino-zero",
        x1: M.left,
        x2: WIDTH - M.right,
        y1: y(0),
        y2: y(0),
      }),
    );
    for (let v = low; v <= 4; v++) {
      const tick = svg(doc, "text", {
        class: "zs-nino-y",
        x: M.left - 8,
        y: y(v) + 3,
      });
      tick.textContent = v === 0 ? "0" : signed(v, 0, t.locale);
      grid.append(tick);
    }
    const [start, finish] = x.domain();
    for (let m = start.getUTCMonth(); ; m++) {
      const at = new Date(Date.UTC(start.getUTCFullYear(), m, 1));
      if (at > finish) {
        break;
      }
      if (at < start) {
        continue;
      }
      const tick = svg(doc, "text", {
        class: "zs-nino-x",
        x: x(at),
        y: HEIGHT - 6,
      });
      tick.textContent = month.format(at);
      grid.append(tick);
    }
    root.append(grid);

    // Strongest past week, as a short reference mark on the right edge.
    const record = strongestWeek(data);
    const recordMark = svg(doc, "g", { class: "zs-nino-record" });
    recordMark.append(
      svg(doc, "line", {
        x1: WIDTH - M.right - 70,
        x2: WIDTH - M.right,
        y1: y(record.weekly.value),
        y2: y(record.weekly.value),
      }),
    );
    const recordLabel = svg(doc, "text", {
      x: WIDTH - M.right - 70,
      y: y(record.weekly.value) + 13,
    });
    recordLabel.textContent = text("peak", {
      event: record.event,
      value: signed(record.weekly.value, 1, t.locale),
    });
    recordMark.append(recordLabel);
    root.append(recordMark);

    const series = svg(doc, "g", { class: "zs-nino-series" });
    const lines = [
      svg(doc, "path", { class: "zs-nino-weekly", d: path(weekly) ?? "" }),
      svg(doc, "path", { class: "zs-nino-daily", d: path(analysis) ?? "" }),
      svg(doc, "path", {
        class: "zs-nino-forecast",
        d: path(forecast) ?? "",
      }),
    ];
    // The reference on top.
    series.append(lines[1], lines[2], lines[0]);
    root.append(series);

    const end = svg(doc, "g", { class: "zs-nino-end" });
    end.append(
      svg(doc, "circle", {
        cx: x(date(last.time)),
        cy: y(last.value),
        r: 4,
      }),
    );
    const endLabel = svg(doc, "text", {
      x: x(date(last.time)) + 8,
      y: y(last.value) - 8,
    });
    endLabel.textContent = `${signed(last.value, 1, t.locale)} °C`;
    end.append(endLabel);
    root.append(end);

    const cursor = svg(doc, "line", {
      class: "zs-nino-cursor",
      y1: M.top,
      y2: HEIGHT - M.bottom,
    });
    root.append(cursor);

    const key = doc.createElement("ul");
    key.className = "zs-nino-key";
    const item = (kind: string, label: string) => {
      const li = doc.createElement("li");
      li.className = `is-${kind}`;
      const swatch = doc.createElement("span");
      swatch.className = "zs-nino-swatch";
      li.append(swatch, label);
      key.append(li);
    };
    item("weekly", text("weekly"));
    if (data.copernicus) {
      item("daily", text("daily"));
      item("forecast", text("forecast"));
    }
    const note = doc.createElement("p");
    note.className = "zs-nino-note";
    note.textContent = text("note");
    host.replaceChildren(root, key, note);

    const [x0, x1] = x.domain().map(Number);
    drawn = { lines, marks: [end, recordMark], cursor, x, span: [x0, x1] };
    if (active) {
      enter();
    }
  };

  fetch(new URL(config.data, context.contentUrl), { signal })
    .then((response) => {
      if (!response.ok) {
        throw new Error(`${config.data}: HTTP ${response.status}`);
      }
      return response.json() as Promise<NinoData>;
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
      const visible = ms >= drawn.span[0] && ms <= drawn.span[1];
      drawn.cursor.style.opacity = visible ? "1" : "0";
      if (visible) {
        const at = String(drawn.x(new Date(ms)));
        drawn.cursor.setAttribute("x1", at);
        drawn.cursor.setAttribute("x2", at);
      }
    },
    destroy() {
      timers.forEach((timer) => win.clearTimeout(timer));
    },
  };
}

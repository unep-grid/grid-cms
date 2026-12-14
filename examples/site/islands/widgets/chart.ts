import { scaleLinear, scaleUtc } from "d3-scale";
import { line } from "d3-shape";
import type { Indicator, Point, TimeStep } from "./series";

const SVG = "http://www.w3.org/2000/svg";

export interface ChartOptions {
  width: number;
  height: number;
  /** Axes with ticks and labels: the dialog chart. Off: a sparkline. */
  axes: boolean;
  locale: string;
  /** Format of the y tick labels. */
  format: (value: number) => string;
  /** Accessible summary of the chart. */
  label: string;
}

function el<K extends keyof SVGElementTagNameMap>(
  doc: Document,
  tag: K,
  attrs: Record<string, string | number> = {},
): SVGElementTagNameMap[K] {
  const node = doc.createElementNS(SVG, tag);
  for (const [key, value] of Object.entries(attrs)) {
    node.setAttribute(key, String(value));
  }
  return node;
}

/** A date at the precision of a series. */
export function formatDate(time: number, step: TimeStep, locale: string) {
  const options: Intl.DateTimeFormatOptions =
    step === "year"
      ? { year: "numeric" }
      : step === "month"
        ? { month: "short", year: "numeric" }
        : { day: "numeric", month: "short", year: "numeric" };
  return new Intl.DateTimeFormat(locale, {
    ...options,
    timeZone: "UTC",
  }).format(time);
}

function extent(values: number[]): [number, number] {
  let min = Infinity;
  let max = -Infinity;
  for (const v of values) {
    min = Math.min(min, v);
    max = Math.max(max, v);
  }
  return [min, max];
}

/**
 * An SVG chart of an indicator from `from` on: bars or a thin line for
 * the measures, a thicker line for the running mean, a dot on the headline
 * value. Colors come from CSS: `currentColor` and `--zs-accent`.
 */
export function renderChart(
  doc: Document,
  data: Indicator,
  from: number,
  options: ChartOptions,
): SVGSVGElement {
  const { width, height, axes } = options;
  const points = data.points.filter((p) => p.x >= from);
  const smooth = (data.smooth ?? []).filter((p) => p.x >= from);
  const margin = axes
    ? { top: 12, right: 16, bottom: 26, left: 44 }
    : { top: 4, right: 4, bottom: 4, left: 4 };
  const ys = [...points, ...smooth].map((p) => p.y);
  if (data.zero) {
    ys.push(0);
  }
  const [y0, y1] = extent(ys);
  const pad = (y1 - y0 || 1) * 0.06;
  const xs = points.map((p) => p.x);
  const [x0, x1] = extent(xs);
  // Bars need half a step of room at each end.
  const half = data.mark === "bars" ? 0.5 * 365.25 * 86_400_000 : 0;
  const x = scaleUtc()
    .domain([x0 - half, x1 + half])
    .range([margin.left, width - margin.right]);
  const y = scaleLinear()
    .domain([y0 - pad, y1 + pad])
    .range([height - margin.bottom, margin.top]);
  if (axes) {
    y.nice(5);
  }

  const svg = el(doc, "svg", {
    viewBox: `0 0 ${width} ${height}`,
    width,
    height,
    role: "img",
    "aria-label": options.label,
    class: `zs-chart zs-chart-${data.mark}`,
  });

  if (axes) {
    const grid = el(doc, "g", { class: "zs-chart-grid" });
    for (const tick of y.ticks(5)) {
      const ty = y(tick);
      grid.append(
        el(doc, "line", {
          x1: margin.left,
          x2: width - margin.right,
          y1: ty,
          y2: ty,
        }),
      );
      const text = el(doc, "text", {
        x: margin.left - 8,
        y: ty,
        "text-anchor": "end",
        "dominant-baseline": "middle",
      });
      text.textContent = options.format(tick);
      grid.append(text);
    }
    const ticks = x.ticks(Math.max(2, Math.floor(width / 110)));
    for (const tick of ticks) {
      const text = el(doc, "text", {
        x: x(tick),
        y: height - 6,
        "text-anchor": "middle",
      });
      text.textContent = String(tick.getUTCFullYear());
      grid.append(text);
    }
    svg.append(grid);
  }

  if (data.zero && y0 - pad < 0 && y1 + pad > 0) {
    svg.append(
      el(doc, "line", {
        class: "zs-chart-zero",
        x1: margin.left,
        x2: width - margin.right,
        y1: y(0),
        y2: y(0),
      }),
    );
  }

  const path = (series: Point[]) =>
    line<Point>()
      .x((p) => x(p.x))
      .y((p) => y(p.y))(series) ?? "";

  if (data.mark === "bars") {
    const bars = el(doc, "g", { class: "zs-chart-measures" });
    const step = (x1 - x0) / Math.max(1, points.length - 1);
    const w = Math.max(1, (x(x0 + step) - x(x0)) * 0.7);
    const base = y(data.zero ? 0 : y.domain()[0]);
    for (const p of points) {
      const top = y(p.y);
      bars.append(
        el(doc, "rect", {
          x: x(p.x) - w / 2,
          y: Math.min(top, base),
          width: w,
          height: Math.max(0.5, Math.abs(base - top)),
        }),
      );
    }
    svg.append(bars);
  } else {
    svg.append(
      el(doc, "path", { class: "zs-chart-measures", d: path(points) }),
    );
  }
  if (smooth.length > 1) {
    svg.append(el(doc, "path", { class: "zs-chart-smooth", d: path(smooth) }));
  }
  const dot = data.value;
  svg.append(
    el(doc, "circle", {
      class: "zs-chart-value",
      cx: x(dot.x),
      cy: y(dot.y),
      r: axes ? 4 : 2.5,
    }),
  );
  return svg;
}

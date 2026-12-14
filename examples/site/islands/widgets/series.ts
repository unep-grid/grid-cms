/**
 * Indicator series read from the CSV files behind graphs.unepgrid.ch.
 * Each reader turns one file into the points a card and its dialog draw,
 * and picks the headline value from those same points: the number shown
 * can never disagree with its chart.
 */

/** One measure: `x` is a UTC time in ms, `y` the value. */
export interface Point {
  x: number;
  y: number;
}

export type TimeStep = "day" | "month" | "year";

export interface Indicator {
  /** The measured series, oldest first. */
  points: Point[];
  /** A running mean of `points`, to read the signal through the noise. */
  smooth?: Point[];
  mark: "line" | "bars";
  /** The headline: the last point of `points` or of `smooth`. */
  value: Point;
  valueFrom: "points" | "smooth";
  /** Precision of the dates, for labels. */
  step: TimeStep;
  /** Draw the zero line: the series is an anomaly or a change. */
  zero: boolean;
}

const YEAR_MS = 365.25 * 86_400_000;
const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

/** Rows of a CSV text; quoted fields may hold commas and doubled quotes. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') {
        quoted = false;
      } else {
        field += c;
      }
    } else if (c === '"') {
      quoted = true;
    } else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") {
        i++;
      }
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += c;
    }
  }
  if (field || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((f) => f.trim() !== ""));
}

/** A number, or undefined for blanks and "NA". */
function num(value: string | undefined): number | undefined {
  const text = value?.trim();
  if (!text || text === "NA") {
    return undefined;
  }
  const n = Number(text);
  return Number.isFinite(n) ? n : undefined;
}

/** `2026/09/15` or `2026-09-15` as a UTC time. */
function parseDate(text: string): number {
  const [y, m, d] = text.trim().split(/[/-]/).map(Number);
  return Date.UTC(y, (m || 1) - 1, d || 1);
}

const yearTime = (year: number) => Date.UTC(year, 0, 1);

function table(text: string): { head: string[]; rows: string[][] } {
  const [head, ...rows] = parseCsv(text);
  if (!head) {
    throw new Error("Empty CSV");
  }
  return { head: head.map((h) => h.trim()), rows };
}

function column(head: string[], name: string): number {
  const i = head.indexOf(name);
  if (i < 0) {
    throw new Error(`Missing CSV column: ${name}`);
  }
  return i;
}

/**
 * Trailing mean over `spanMs`: each point is the mean of the measures in
 * (x - spanMs, x]. Points come once the window holds `minCount` measures.
 */
export function runningMean(
  points: readonly Point[],
  spanMs: number,
  minCount: number,
): Point[] {
  const out: Point[] = [];
  let start = 0;
  let sum = 0;
  points.forEach((p, i) => {
    sum += p.y;
    while (points[start].x <= p.x - spanMs) {
      sum -= points[start].y;
      start++;
    }
    const count = i - start + 1;
    if (count >= minCount) {
      out.push({ x: p.x, y: sum / count });
    }
  });
  return out;
}

function last(points: readonly Point[]): Point {
  const point = points[points.length - 1] as Point | undefined;
  if (!point) {
    throw new Error("No data in series");
  }
  return point;
}

function indicator(
  fields: Omit<Indicator, "value" | "valueFrom">,
  valueFrom: Indicator["valueFrom"] = "points",
): Indicator {
  const source = valueFrom === "smooth" ? fields.smooth : fields.points;
  return { ...fields, value: last(source ?? []), valueFrom };
}

/**
 * Mauna Loa monthly CO₂ (`Date, Monthly Data, …`). The headline is the
 * mean of the last 12 months: it holds no seasonal cycle, unlike the
 * monthly values or their 12-month maximum.
 */
function co2Concentration(text: string): Indicator {
  const { head, rows } = table(text);
  const value = column(head, "Monthly Data");
  const points = rows.flatMap((r) => {
    const y = num(r[value]);
    return y === undefined ? [] : [{ x: parseDate(r[0]), y }];
  });
  const smooth = runningMean(points, YEAR_MS - 5 * 86_400_000, 12);
  return indicator(
    { points, smooth, mark: "line", step: "month", zero: false },
    "smooth",
  );
}

/** One value per year from a `Date|Year` column and a value column. */
function yearly(text: string, name: string, scale = 1): Point[] {
  const { head, rows } = table(text);
  const value = column(head, name);
  return rows.flatMap((r) => {
    const year = num(r[0]);
    const y = num(r[value]);
    return year === undefined || y === undefined
      ? []
      : [{ x: yearTime(year), y: y * scale }];
  });
}

/** Annual CO₂ growth at Mauna Loa (`Date, Annual increase, …`), ppm/yr. */
function co2Growth(text: string): Indicator {
  const points = yearly(text, "Annual increase");
  const smooth = runningMean(points, 10 * YEAR_MS - YEAR_MS / 2, 10);
  return indicator({ points, smooth, mark: "bars", step: "year", zero: true });
}

/** Annual global temperature anomaly, one dataset column. */
function temperatureAnnual(text: string, dataset: string): Indicator {
  const points = yearly(text, dataset);
  return indicator({ points, mark: "bars", step: "year", zero: true });
}

/** Monthly anomalies laid out as rows of months and columns of years. */
function temperatureMonthly(text: string): Indicator {
  const { head, rows } = table(text);
  const points: Point[] = [];
  head.slice(1).forEach((yearText, c) => {
    const year = Number(yearText);
    rows.forEach((r) => {
      const month = MONTHS.indexOf(r[0].trim());
      const y = num(r[c + 1]);
      if (month >= 0 && y !== undefined && Number.isFinite(year)) {
        points.push({ x: Date.UTC(year, month, 15), y });
      }
    });
  });
  points.sort((a, b) => a.x - b.x);
  const smooth = runningMean(points, YEAR_MS - 5 * 86_400_000, 12);
  return indicator({ points, smooth, mark: "line", step: "month", zero: true });
}

/**
 * Daily Arctic sea ice extent laid out as rows of days (`17/Oct`) and
 * columns of years, with the 1981–2010 mean of each day last. The series
 * is the gap to that mean: extent alone mostly shows the seasons. The mean
 * is given every other day; the days between take the mean of both sides.
 */
function arcticSeaIce(text: string): Indicator {
  const { head, rows } = table(text);
  const avg = column(head, "Average_1981_2010");
  const means = rows.map((r) => num(r[avg]));
  const mean = (i: number): number | undefined => {
    if (means[i] !== undefined) {
      return means[i];
    }
    const n = means.length;
    const before = means[(i - 1 + n) % n];
    const after = means[(i + 1) % n];
    return before !== undefined && after !== undefined
      ? (before + after) / 2
      : undefined;
  };
  const points: Point[] = [];
  head.forEach((yearText, c) => {
    const year = Number(yearText);
    if (c === 0 || c === avg || !Number.isFinite(year)) {
      return;
    }
    rows.forEach((r, i) => {
      const [day, monthName] = r[0].trim().split("/");
      const month = MONTHS.indexOf(monthName);
      const y = num(r[c]);
      const m = mean(i);
      if (month < 0 || y === undefined || m === undefined) {
        return;
      }
      const x = Date.UTC(year, month, Number(day));
      // 29/Feb of a common year rolls over to 1/Mar: skip it.
      if (new Date(x).getUTCMonth() === month) {
        points.push({ x, y: y - m });
      }
    });
  });
  points.sort((a, b) => a.x - b.x);
  const smooth = runningMean(points, YEAR_MS, 150);
  return indicator({ points, smooth, mark: "line", step: "day", zero: true });
}

/**
 * Satellite global mean sea level (`date`, one column per mission,
 * `Moving Average`): the first mission with a value on each date, as the
 * change from the 1993 mean, the first full year of the record. The
 * headline is the mean of the last 12 months, which removes the seasons.
 */
function seaLevel(text: string): Indicator {
  const { head, rows } = table(text);
  const missions = head
    .map((name, i) => ({ name, i }))
    .filter(({ name }) => name !== "date" && name !== "Moving Average");
  const points = rows.flatMap((r) => {
    const y = missions.map(({ i }) => num(r[i])).find((v) => v !== undefined);
    return y === undefined ? [] : [{ x: parseDate(r[0]), y }];
  });
  const first = points.filter((p) => new Date(p.x).getUTCFullYear() === 1993);
  if (first.length) {
    const base = first.reduce((sum, p) => sum + p.y, 0) / first.length;
    points.forEach((p) => (p.y -= base));
  }
  const smooth = runningMean(points, YEAR_MS, 20);
  return indicator(
    { points, smooth, mark: "line", step: "day", zero: true },
    smooth.length ? "smooth" : "points",
  );
}

/**
 * WGMS reference glaciers (`Year, …, REF_regionAVG, …`): mean annual mass
 * balance, mm water equivalent, read in metres.
 */
function glacierBalance(text: string): Indicator {
  const points = yearly(text, "REF_regionAVG", 1 / 1000);
  const smooth = runningMean(points, 10 * YEAR_MS - YEAR_MS / 2, 10);
  return indicator({ points, smooth, mark: "bars", step: "year", zero: true });
}

/** Readers by series id, as named in the widget config. */
export const SERIES: Record<string, (text: string) => Indicator> = {
  "co2-concentration": co2Concentration,
  "co2-growth": co2Growth,
  "temperature-annual-nasa": (text) =>
    temperatureAnnual(text, "NASA Goddard Institute for Space Studies"),
  "temperature-annual-hadcrut": (text) =>
    temperatureAnnual(text, "Met Office Hadley Centre/Climatic Research Unit"),
  "temperature-monthly": temperatureMonthly,
  "arctic-sea-ice": arcticSeaIce,
  "sea-level": seaLevel,
  "glacier-balance": glacierBalance,
};

/** Points from `from` (a UTC time) on, for the compact card. */
export function since(points: readonly Point[], from: number): Point[] {
  return points.filter((p) => p.x >= from);
}

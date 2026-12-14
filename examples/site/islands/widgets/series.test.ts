import { describe, expect, it } from "vitest";
import { SERIES, parseCsv, runningMean, since, type Point } from "./series";

const year = (y: number) => Date.UTC(y, 0, 1);

describe("parseCsv", () => {
  it("reads quoted fields, doubled quotes, CRLF and blank lines", () => {
    expect(parseCsv('a,"b, c","d ""e"""\r\n\r\n1,,3\n')).toEqual([
      ["a", "b, c", 'd "e"'],
      ["1", "", "3"],
    ]);
  });
});

describe("runningMean", () => {
  it("averages a trailing window once it is full", () => {
    const points: Point[] = [1, 2, 3, 4, 5].map((y, i) => ({
      x: year(2000 + i),
      y,
    }));
    const span = 3 * 365.25 * 86_400_000 - 86_400_000;
    expect(runningMean(points, span, 3)).toEqual([
      { x: year(2002), y: 2 },
      { x: year(2003), y: 3 },
      { x: year(2004), y: 4 },
    ]);
  });
});

describe("series readers", () => {
  it("CO₂: the headline is the last 12-month mean, not a monthly peak", () => {
    const rows = Array.from({ length: 24 }, (_, i) => {
      const m = i % 12;
      // A seasonal cycle on a flat level of 400.
      const value = 400 + (m < 6 ? 3 : -3);
      return `${2024 + Math.floor(i / 12)}/${String(m + 1).padStart(2, "0")}/15,${value},`;
    });
    const data = SERIES["co2-concentration"](
      ["Date,Monthly Data,Trend", ...rows].join("\n"),
    );
    expect(data.valueFrom).toBe("smooth");
    expect(data.value.y).toBeCloseTo(400);
    expect(data.value.x).toBe(Date.UTC(2025, 11, 15));
    expect(data.points).toHaveLength(24);
  });

  it("monthly temperature: months as rows, years as columns", () => {
    const text = [
      "Year,2025,2026",
      "Jan,1.10,1.41",
      "Feb,1.20,1.52",
      "Mar,1.30,",
    ].join("\n");
    const data = SERIES["temperature-monthly"](text);
    expect(data.points.map((p) => p.y)).toEqual([1.1, 1.2, 1.3, 1.41, 1.52]);
    expect(data.value).toEqual({ x: Date.UTC(2026, 1, 15), y: 1.52 });
    expect(data.zero).toBe(true);
  });

  it("Arctic sea ice: the gap to the same-day mean, filling its blanks", () => {
    const text = [
      "Day,2025,2026,Average_1981_2010",
      "1/Jan,13.0,12.0,",
      "2/Jan,13.1,12.1,14.0",
      "3/Jan,13.2,,",
      "4/Jan,13.3,,14.4",
    ].join("\n");
    const data = SERIES["arctic-sea-ice"](text);
    // 1/Jan has no mean: it takes the mean of 31/Dec… here 4/Jan and 2/Jan.
    expect(data.points[0].y).toBeCloseTo(13.0 - 14.2);
    expect(data.points[2].y).toBeCloseTo(13.2 - 14.2);
    expect(data.value).toEqual({
      x: Date.UTC(2026, 0, 2),
      y: expect.closeTo(-1.9) as number,
    });
  });

  it("sea level: first mission on each date, from the 1993 mean", () => {
    const text = [
      "date,TOPEX.Poseidon,Jason.1,Moving Average",
      "1993/01/01,-10,,",
      "1993/07/01,-6,,",
      "2002/01/01,10,12,",
      "2002/07/01,,20,",
    ].join("\n");
    const data = SERIES["sea-level"](text);
    expect(data.points.map((p) => p.y)).toEqual([-2, 2, 18, 28]);
  });

  it("sea level: the headline is the mean of the last 12 months", () => {
    const start = Date.UTC(1993, 0, 1);
    const rows = Array.from({ length: 40 }, (_, i) => {
      const day = new Date(start + i * 10 * 86_400_000);
      return `${day.toISOString().slice(0, 10).split("-").join("/")},${i},`;
    });
    const text = ["date,TOPEX.Poseidon,Moving Average", ...rows].join("\n");
    const data = SERIES["sea-level"](text);
    const last = data.points[data.points.length - 1]!;
    expect(data.valueFrom).toBe("smooth");
    expect(data.value.x).toBe(last.x);
    expect(data.value.y).toBeLessThan(last.y);
  });

  it("glaciers: annual balance in metres, as bars", () => {
    const text = [
      "Year,MB_REF_count,REF_regionAVG,REF_regionAVG_cum-rel-1970",
      "2024,60,-1039,-27018",
      "2025,59,-1091,-28109",
    ].join("\n");
    const data = SERIES["glacier-balance"](text);
    expect(data.mark).toBe("bars");
    expect(data.value).toEqual({ x: year(2025), y: -1.091 });
  });

  it("annual temperature: one dataset column, blanks skipped", () => {
    const text = [
      "Date,NOAA National Climatic Data Center,NASA Goddard Institute for Space Studies",
      "1880,,0.1",
      "2025,1.38,1.47",
    ].join("\n");
    expect(SERIES["temperature-annual-nasa"](text).value).toEqual({
      x: year(2025),
      y: 1.47,
    });
  });

  it("throws on a missing column or an empty series", () => {
    expect(() => SERIES["co2-growth"]("Date,Other\n2025,1")).toThrow(
      /Annual increase/,
    );
    expect(() => SERIES["co2-growth"]("Date,Annual increase\n2025,")).toThrow(
      /No data/,
    );
  });

  it("since keeps the points from a time on", () => {
    const points = [
      { x: year(1999), y: 1 },
      { x: year(2001), y: 2 },
    ];
    expect(since(points, year(2000))).toEqual([{ x: year(2001), y: 2 }]);
  });
});

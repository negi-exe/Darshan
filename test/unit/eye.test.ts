import { describe, expect, it } from "vitest";
import { describeRule } from "../../src/shared/alerts";
import { headlineSchema, sliceOfList, sliceTime } from "../../src/shared/headlines";
import { toSave } from "../../src/client/archive/data";
import { gazeAt, smallPixel } from "../../src/client/intro/small-eye";
import { parseHeadlines } from "../../src/client/map/parse";
import fixtures from "../fixtures/map.json";

describe("the logo's eye", () => {
  it("looks toward the cursor, and fully once it is far enough", () => {
    expect(gazeAt(0, 0)).toEqual({ x: 0, y: 0 });
    expect(gazeAt(-900, 0)).toEqual({ x: -7, y: 0 });
    expect(gazeAt(0, 900)).toEqual({ x: 0, y: 3 });
    expect(gazeAt(80, 0).x).toBe(4);
  });
  it("moves the pupil and closes", () => {
    const pupil = smallPixel(17, 13, { x: 0, y: 0, open: true });
    expect(smallPixel(24, 13, { x: 7, y: 0, open: true })).toEqual(pupil);
    expect(smallPixel(17, 13, { x: 0, y: 0, open: false })).not.toEqual(pupil);
  });
});

describe("saving headlines", () => {
  it("names the quarter-hour of a list", () => {
    expect(sliceOfList("https://storage.googleapis.com/data.gdeltproject.org/gdeltv3/gal/20261231164600.gal.json.gz")).toBe("20261231164500");
    expect(sliceOfList("https://source.example/")).toBeNull();
    expect(sliceTime("20261231164500")).toBe(Date.UTC(2026, 11, 31, 16, 45));
  });
  it("sends what GDELT gave, in the form the Worker accepts", () => {
    const { items } = parseHeadlines({ text: fixtures.headlines.map((row) => JSON.stringify(row)).join("\n"), sourceUrl: "https://source.example/", retrievedAt: "2026-12-31T06:20:00.000Z" });
    expect(items.length).toBeGreaterThan(0);
    for (const row of toSave(items)) expect(headlineSchema.safeParse(row).success).toBe(true);
  });
});

it("says what each alert waits for", () => {
  expect(describeRule({ kind: "price", label: "BTC", measure: "below", threshold: 5 })).toBe("BTC falls below 5");
  expect(describeRule({ kind: "weather", label: "Oslo", measure: "coldest", threshold: -20 })).toBe("Oslo: colder than -20 °C, today or tomorrow");
});

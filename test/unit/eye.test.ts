import { describe, expect, it } from "vitest";
import { describeRule } from "../../src/shared/alerts";
import { headlineSchema, sliceOfList, sliceTime } from "../../src/shared/headlines";
import { toSave } from "../../src/client/archive/data";
import { gazeAt, smallPixel } from "../../src/client/intro/small-eye";
import { Pet, type Mood } from "../../src/client/intro/mood";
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
    const pupil = smallPixel(17, 13, { x: 0, y: 0, open: true, mood: "calm" });
    expect(smallPixel(24, 13, { x: 7, y: 0, open: true, mood: "calm" })).toEqual(pupil);
    expect(smallPixel(17, 13, { x: 0, y: 0, open: false, mood: "calm" })).not.toEqual(pupil);
  });
});

describe("the eye's moods", () => {
  const [NOON, NIGHT] = [12, 2];
  it("gets sleepy when left alone, sooner at night, and wakes with a start", () => {
    const pet = new Pet(0);
    expect([1_000, 50_000, 130_000].map((now) => pet.at(now, NOON))).toEqual(["calm", "sleepy", "asleep"]);
    expect(pet.at(50_000, NIGHT)).toBe("asleep");
    pet.notice(130_000, NOON);
    expect([130_100, 132_000].map((now) => pet.at(now, NOON))).toEqual(["surprised", "calm"]);
  });
  it("gets angry when poked again and again, not when clicked now and then", () => {
    const pet = new Pet(0);
    for (const now of [0, 3_000, 6_000, 9_000]) pet.poke(now);
    expect(pet.at(9_100, NOON)).toBe("calm");
    for (const now of [9_300, 9_600, 9_900]) pet.poke(now);
    expect([pet.at(10_000, NOON), pet.at(20_000, NOON)]).toEqual(["angry", "calm"]);
  });
  it("is happy when stroked back and forth, and forgives", () => {
    const pet = new Pet(0);
    const stroke = (from: number) => { [5, -5, 5, -5].slice(0, 3).forEach((dx, index) => { pet.stroke(from + index * 200, from % 2_000 === 0 ? dx : -dx); }); };
    for (let now = 0; now < 1_000; now += 100) pet.stroke(now, 5);
    expect(pet.at(1_000, NOON)).toBe("calm");
    stroke(3_000);
    expect(pet.at(3_500, NOON)).toBe("excited");
    for (const now of [9_000, 9_100, 9_200, 9_300]) pet.poke(now);
    expect(pet.at(9_400, NOON)).toBe("angry");
    stroke(10_000);
    expect(pet.at(10_500, NOON)).toBe("calm");
  });
  it("draws a different face for each", () => {
    const face = (mood: Mood) => Array.from({ length: 36 * 24 }, (_, at) => smallPixel(at % 36, Math.floor(at / 36), { x: 0, y: 0, open: true, mood })?.join() ?? "").join("|");
    const moods: Mood[] = ["calm", "excited", "surprised", "sleepy", "asleep", "angry"];
    expect(new Set(moods.map(face)).size).toBe(moods.length);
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

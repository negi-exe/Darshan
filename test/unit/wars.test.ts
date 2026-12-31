import { describe, expect, it } from "vitest";
import { drawEye, OPENING_MS, poseAt } from "../../src/client/intro/draw-eye";
import { outlineAreas } from "../../src/client/map/fronts";
import { nightArea, sunAt } from "../../src/client/map/night";
import { parseConflicts, parseDisplaced, parseHeat } from "../../src/client/map/parse";
import type { FeedFile } from "../../src/client/map/read";
import { parseWars, readMark, WAR_PAGES, WARS } from "../../src/client/map/wars";
import fixtures from "../fixtures/map.json";
import answer from "../fixtures/wars.json";

const file = (text: string): FeedFile => ({ text, sourceUrl: "https://source.example/", retrievedAt: "2026-12-31T00:00:00Z" });

describe("who holds each town", () => {
  it("reads towns, pressure and contested places, and leaves out the rest", () => {
    const { wars, missing, skipped } = parseWars(file(JSON.stringify(answer)));
    expect(wars).toHaveLength(1);
    expect(missing).toEqual(WARS.slice(1).map(({ name }) => name));
    expect(skipped).toBe(1);
    const [ukraine] = wars;
    expect(ukraine?.items.map(({ title }) => title)).toEqual(["Westtown: held by Ukraine", "Easttown: held by Russia", "Midtown: contested by Russia and Ukraine"]);
    expect(ukraine?.items[0]).toMatchObject({ weight: 3, sourceUrl: "https://en.wikipedia.org/w/index.php?oldid=11", link: "https://en.wikipedia.org/wiki/Westtown%2C_Test_Oblast" });
    expect(ukraine?.items[0]?.facts).toContainEqual(["Pressure from", "Russia"]);
    expect(ukraine).toMatchObject({ edited: "2026-12-13T11:53:42Z", contested: 1 });
    expect(ukraine?.fronts.length).toBeGreaterThan(0);
  });

  it("fails when no map can be read", () => {
    expect(() => parseWars(file('{"query":{"pages":[]}}'))).toThrow();
    expect(() => parseWars(file("<html>"))).toThrow();
  });

  it.each([
    ["Dot green 0d0.svg", "held", ["0d0"]], ["Dot_yellow_ff4.svg", "held", ["yellow"]], ["Map-dot-grey-68a.svg", "held", ["grey"]], ["Location dot dark red.svg", "held", ["darkred"]], ["Dot green ff4.svg", "held", ["lime"]],
    ["Location dot red-blue.svg", "shared", ["red", "blue"]], ["Map-ctl2-red+lime.svg", "shared", ["red", "lime"]], ["80x80-red-lime-anim.gif", "contested", ["red", "lime"]],
    ["map-circle-red.svg", "surrounded", ["red"]], ["Map-arcWW-lime.svg", "pressed", ["lime"]],
  ])("understands %s", (picture, kind, colors) => {
    expect(readMark(picture)).toEqual({ kind, colors });
  });

  it("ignores bases, oil fields and overlays", () => {
    expect(["Abm-red-icon.png", "Gota01.svg", "Myanmar Roadmap.png", "Map-peak-red.svg", "4x4dot-red.svg", ""].map(readMark)).toEqual([null, null, null, null, null, null]);
  });

  it("asks only for fixed pages, few enough for one request", () => {
    expect(WAR_PAGES.length).toBeLessThanOrEqual(50);
    expect(WAR_PAGES.every((title) => /^Module:[^|]+ map$/.test(title))).toBe(true);
  });
});

describe("estimated fronts", () => {
  const place = (lon: number, camp: string, lat = 0) => ({ lat, lon, camp, color: camp });

  it("puts the line halfway between two camps, once", () => {
    const { fronts, patches } = outlineAreas([place(0, "a"), place(0.2, "b")]);
    expect(patches).toHaveLength(2);
    expect(fronts).toHaveLength(1);
    expect(fronts[0]?.map(([lon]) => lon)).toEqual([0.1, 0.1]);
  });

  it("draws nothing between friends, or towns too far apart to say", () => {
    expect(outlineAreas([place(0, "a"), place(0.2, "a")]).fronts).toEqual([]);
    expect(outlineAreas([place(0, "a"), place(3, "b")]).fronts).toEqual([]);
    expect(outlineAreas([])).toEqual({ fronts: [], patches: [] });
  });

  it("lets a town between two others hide them from each other", () => {
    const { fronts } = outlineAreas([place(0, "a"), place(0.1, "a"), place(0.2, "b")]);
    expect(fronts).toHaveLength(1);
    expect(fronts[0]?.[0][0]).toBeCloseTo(0.15);
  });
});

describe("day and night", () => {
  it("knows where the sun is", () => {
    const solstice = sunAt(Date.UTC(2026, 11, 21, 12));
    expect(solstice.lat).toBeCloseTo(-23.4, 0);
    expect(Math.abs(solstice.lon)).toBeLessThan(2);
    expect(sunAt(Date.UTC(2026, 5, 21, 18)).lon).toBeCloseTo(-90, -1);
  });

  it("closes the dark half over the pole without sun", () => {
    expect(nightArea(Date.UTC(2026, 11, 21, 12)).coordinates[0]?.[0]).toEqual([-180, 90]);
    expect(nightArea(Date.UTC(2026, 5, 21, 12)).coordinates[0]?.[0]).toEqual([-180, -90]);
  });
});

describe("heat near fighting", () => {
  const header = "latitude,longitude,bright_ti4,scan,track,acq_date,acq_time,satellite,confidence,version,bright_ti5,frp,daynight";
  const row = (lat: number, lon: number, confidence = "nominal") => `${lat},${lon},345.2,0.69,0.74,2026-12-30,0037,N20,${confidence},2.0NRT,294.36,16.83,N`;
  const conflicts = file(fixtures.conflicts);

  it("keeps only what is near recorded fighting", () => {
    const { lat, lon } = parseConflicts(conflicts).items[0]?.at ?? { lat: 0, lon: 0 };
    const { items, skipped } = parseHeat(file([header, row(lat, lon), row(lat, lon + 0.1, "low"), row(-60, 0), `${lat},${lon},,,,bad,,,,,,,`].join("\n")), conflicts);
    expect(items.map(({ at, time }) => ({ at, time }))).toEqual([{ at: { lat, lon }, time: Date.UTC(2026, 11, 30, 0, 37) }]);
    expect(skipped).toBe(1);
  });

  it("tells an empty file from a broken one", () => {
    expect(parseHeat(file(header), conflicts).items).toEqual([]);
    expect(() => parseHeat(file("<html>sorry</html>"), conflicts)).toThrow();
  });
});

it("adds up displaced people for the newest year with figures", () => {
  const row = (year: number, iso: string, idps: number | string) => ({ year, coo_iso: iso, coo_name: iso, refugees: 20_000, asylum_seekers: "0", idps, oip: "-" });
  const totals = file(JSON.stringify({ items: [row(2025, "SDN", 5), row(2026, "SDN", 6_000_000), { ...row(2026, "AFG", 0), refugees: 5 }, { ...row(2027, "SDN", "0"), refugees: "0" }] }));
  const { items } = parseDisplaced(totals, file(JSON.stringify({ items: [{ iso: "SDN", iso2: "SD" }] })), file(JSON.stringify({ source: "x", retrievedAt: "x", nuclear: [], bases: [], spaceports: [], waterways: [], countries: { SD: [15, 32] } })));
  expect(items).toMatchObject([{ title: "SDN, 6,020,000 people displaced", at: { lat: 15, lon: 32 }, weight: 3 }]);
});

describe("the opening eye", () => {
  it("starts closed, looks left, then right, then ahead", () => {
    expect(poseAt(0)).toEqual({ open: 0, look: 0 });
    expect(poseAt(1_200)).toEqual({ open: 1, look: -1 });
    expect(poseAt(1_900)).toEqual({ open: 1, look: 1 });
    expect(poseAt(OPENING_MS)).toEqual({ open: 1, look: 0 });
  });

  it("draws something for every pose", () => {
    const sizes = [0, 0.3, 0.6, 1].map((open) => {
      let drawn = 0;
      drawEye({ createImageData: (width: number, height: number) => ({ data: new Uint8ClampedArray(width * height * 4) }), putImageData: ({ data }: ImageData) => { drawn = data.filter((value, index) => index % 4 === 3 && value > 0).length; } } as unknown as CanvasRenderingContext2D, { open, look: 0 });
      return drawn;
    });
    expect(Math.min(...sizes)).toBeGreaterThan(1_000);
  });
});

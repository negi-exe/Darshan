import { afterEach, describe, expect, it, vi } from "vitest";
import { recentSlices, sliceName } from "../../src/shared/map";
import { chooseItems } from "../../src/client/map/briefing";
import { inRange, LAYERS } from "../../src/client/map/layers";
import * as parse from "../../src/client/map/parse";
import { parseCsv, readFeed, type FeedFile } from "../../src/client/map/read";
import { DEFAULT_VIEW, readView, writeView } from "../../src/client/map/view";
import fixtures from "../fixtures/map.json";

const RETRIEVED = "2026-12-31T06:20:00.000Z";
const file = (value: unknown): FeedFile => ({ text: typeof value === "string" ? value : JSON.stringify(value), sourceUrl: "https://source.example/feed", retrievedAt: RETRIEVED });
const lines = (rows: unknown[]) => file(rows.map((row) => (typeof row === "string" ? row : JSON.stringify(row))).join("\n"));
const fact = (item: parse.MapItem | undefined, label: string) => item?.facts.find(([name]) => name === label)?.[1];
const reportsZip = Uint8Array.from(atob(fixtures.reportsZip), (char) => char.charCodeAt(0));
const gzip = (content: BlobPart) => new Response(new Blob([content]).stream().pipeThrough(new CompressionStream("gzip"))).arrayBuffer();
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("feeds, from trimmed real answers", () => {
  it("gives every item its provenance and raw value", () => {
    const all = [
      parse.parseQuakes(file(fixtures.quakes)), parse.parseNatural(file(fixtures.natural)), parse.parseDisasters(file(fixtures.disasters)),
      parse.parseConflicts(file(fixtures.conflicts)), parse.parseReports(lines(fixtures.reports)), parse.parseHeadlines(lines(fixtures.headlines)),
      parse.parseAircraft(file(fixtures.aircraft)), parse.parseShips(file(fixtures.ships), file(fixtures.shipDetails)),
      parse.parseFinnishCameras(file(fixtures.camerasFi)), parse.parseLondonCameras(file(fixtures.camerasLondon)), parse.parseSingaporeCameras(file(fixtures.camerasSg)),
    ];
    for (const { items } of all) {
      expect(items.length).toBeGreaterThan(0);
      for (const item of items) {
        expect(item).toMatchObject({ sourceUrl: "https://source.example/feed", retrievedAt: RETRIEVED });
        expect(item.sourceName).not.toBe("");
        expect(item.raw).toBeTruthy();
      }
    }
    expect(JSON.stringify(all)).not.toContain("PRIVATE");
  });

  it("reads earthquakes", () => {
    const { items, skipped } = parse.parseQuakes(file(fixtures.quakes));
    expect(skipped).toBe(0);
    expect(items[1]?.title).toMatch(/^M \d\.\d earthquake, /);
    expect(items[1]?.link).toMatch(/^https:\/\/earthquake\.usgs\.gov\//);
  });

  it("keeps only the newest position of a natural event, and the middle of an area", () => {
    const { items } = parse.parseNatural(file(fixtures.natural));
    expect(items).toHaveLength(2);
    const dates = fixtures.natural.features.slice(0, 3).map((feature) => Date.parse(feature.properties.date));
    expect(items[0]?.time).toBe(Math.max(...dates));
    expect(items[1]?.at).toEqual({ lat: 23, lon: 12 });
    expect(fact(items[1], "Drawn at")).toBeTruthy();
  });

  it("leaves small earthquakes out of the disaster alerts", () => {
    const { items } = parse.parseDisasters(file(fixtures.disasters));
    expect(items).toHaveLength(2);
    expect(items[0]?.weight).toBeGreaterThan(1);
  });

  it("reads conflict events, reports a bad row, and never keeps the article text", () => {
    const { items, skipped } = parse.parseConflicts(file(fixtures.conflicts));
    expect(skipped).toBe(1);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ title: "Fighting that involves a state, North state, Exampleland", at: { lat: 9.5, lon: 8.25 }, weight: 2, time: Date.UTC(2026, 10, 3) });
    expect(fact(items[0], "Sides")).toBe("Government of Exampleland and not identified");
    expect(fact(items[0], "Deaths, best estimate")).toBe("31 (from 20 to 40)");
  });

  it("keeps armed conflict with a precise place from GDELT, once per article", () => {
    const { items } = parse.parseReports(lines(fixtures.reports));
    expect(items.map((item) => item.title)).toEqual(["Fighting with artillery or tanks reported, Exampletown, Example Region"]);
    expect(fact(items[0], "Reliability")).toContain("Not checked by a person");
  });

  it("keeps matching English headlines once each", () => {
    expect(parse.parseHeadlines(lines(fixtures.headlines)).items.map((item) => item.title)).toEqual(["Ceasefire holds along the border", "Floods <img src=x onerror=alert(1)> cut roads"]);
  });

  it("leaves out aircraft without a position, and private boats", () => {
    expect(parse.parseAircraft(file(fixtures.aircraft))).toMatchObject({ skipped: 0, items: { length: 2 } });
    expect(parse.parseShips(file(fixtures.ships), file(fixtures.shipDetails)).items).toHaveLength(1);
    for (const type of [0, 30, 33, 36, 37, 90, 99]) expect(parse.shipKind(type), String(type)).toBeNull();
  });

  it("accepts camera pictures only from the agencies' own addresses", () => {
    const london = structuredClone(fixtures.camerasLondon);
    for (const property of london[0]?.additionalProperties ?? []) if (property.key === "imageUrl") property.value = "https://evil.example/x.jpg";
    expect(parse.parseLondonCameras(file(london)).items).toEqual([]);
    const singapore = structuredClone(fixtures.camerasSg);
    for (const camera of singapore.items[0]?.cameras ?? []) camera.image = "https://evil.example/x.jpg";
    expect(() => parse.parseSingaporeCameras(file(singapore))).toThrow(/could not be read/);
  });

  it("fails loudly when a format changes, instead of showing nothing", () => {
    expect(() => parse.parseQuakes(file({ features: [{ id: 1 }] }))).toThrow(/could not be read/);
    expect(() => parse.parseQuakes(file("<html>"))).toThrow(/could not be read/);
    expect(() => parse.parseReports(file("a\tb\n"))).toThrow(/could not be read/);
    expect(() => parse.parseConflicts(file("id,other\n1,2\n"))).toThrow(/could not be read/);
  });

  it("treats a real empty answer as empty", () => {
    expect(parse.parseQuakes(file({ features: [] }))).toEqual({ items: [], skipped: 0 });
  });

  it("ignores links that are not web pages", () => {
    expect(parse.webLink("javascript:alert(1)")).toBeUndefined();
    expect(parse.webLink("https://a.example/x")).toBe("https://a.example/x");
  });
});

describe("files", () => {
  const read = (body: BodyInit) => readFeed(new Response(body, { headers: { "X-Source-Url": "https://source.example/f", "X-Retrieved-At": RETRIEVED } }));

  it("unpacks plain, gzip and zip files", async () => {
    expect(await read("plain")).toEqual({ text: "plain", sourceUrl: "https://source.example/f", retrievedAt: RETRIEVED });
    expect((await read(await gzip("squeezed é"))).text).toBe("squeezed é");
    expect((await read(reportsZip)).text).toBe(`${fixtures.reports.join("\n")}\n`);
  });

  it("refuses a damaged file and one that unpacks too large", async () => {
    await expect(read(reportsZip.slice(0, 400))).rejects.toThrow(/could not be read/);
    await expect(read(await gzip(new Uint8Array(25 * 1_024 * 1_024)))).rejects.toThrow(/too large/);
  });

  it("reads quoted CSV", () => {
    expect(parseCsv('\ufeffa,b\r\n"x, ""y""\nz",2\r\n')).toEqual([{ a: 'x, "y"\nz', b: "2" }]);
  });
});

describe("layers", () => {
  const load = (id: keyof typeof LAYERS) => LAYERS[id].load("7d", new AbortController().signal);

  it("shows the reports that arrived, says when many are missing, and fails when none came", async () => {
    let calls = 0;
    vi.stubGlobal("fetch", () => Promise.resolve(++calls > 4 ? new Response(null, { status: 204 }) : new Response(reportsZip)));
    const { items, problems } = await load("reports");
    expect(items).toHaveLength(1);
    expect(problems).toEqual(["12 of the last 16 quarter-hours are missing."]);
    vi.stubGlobal("fetch", () => Promise.resolve(new Response(null, { status: 204 })));
    await expect(load("reports")).rejects.toThrow(/published nothing/);
  });

  it("names the camera source that failed", async () => {
    vi.stubGlobal("fetch", (path: string) =>
      Promise.resolve(path.endsWith("cameras-fi") ? Response.json(fixtures.camerasFi) : Response.json({ error: { code: "x", message: "Timed out.", requestId: "r" } }, { status: 502 })));
    const { items, problems } = await load("cameras");
    expect(items).toHaveLength(1);
    expect([...problems].sort()).toEqual(["London is missing. Timed out.", "Singapore is missing. Timed out."]);
  });

  it("applies the time range only to layers that follow it", () => {
    const now = Date.UTC(2026, 11, 31);
    const old = { ...(parse.parseQuakes(file(fixtures.quakes)).items[0] as parse.MapItem), time: now - 2 * 86_400_000 };
    expect(inRange("quakes", [old], "24h", now)).toEqual([]);
    expect(inRange("quakes", [old], "7d", now)).toEqual([old]);
    expect(inRange("conflicts", [old], "24h", now)).toEqual([old]);
  });

  it("chooses only recent, serious items for a briefing", () => {
    const now = Date.UTC(2026, 11, 31);
    const base = parse.parseQuakes(file(fixtures.quakes)).items[0] as parse.MapItem;
    const item = (id: string, weight: 0 | 2, hours: number) => ({ ...base, id, weight, time: now - hours * 3_600_000 });
    expect(chooseItems({ quakes: [item("small", 0, 1), item("old", 2, 30), item("yes", 2, 2)] }, [item("news", 0, 1)], now).map(({ item: { id } }) => id)).toEqual(["yes", "news"]);
  });
});

describe("addresses", () => {
  it("round-trips a view and repairs a bad one", () => {
    const view = { lat: 28, lon: 45, zoom: 3.5, range: "24h" as const, background: "map" as const, overlay: "radar" as const, layers: ["quakes" as const, "ships" as const] };
    expect(readView(writeView(view))).toEqual(view);
    expect(readView(writeView({ ...view, layers: [] })).layers).toEqual([]);
    expect(readView("#lat=999&zoom=abc&range=toString&layers=quakes,evil")).toEqual({ ...DEFAULT_VIEW, lat: 85, layers: ["quakes"] });
  });

  it("names quarter-hours the way GDELT does", () => {
    const time = Date.UTC(2026, 0, 1, 0, 7, 9);
    expect(sliceName(time)).toBe("20260101000000");
    expect(recentSlices(time, 2)).toEqual(["20260101000000", "20251231234500"]);
  });
});

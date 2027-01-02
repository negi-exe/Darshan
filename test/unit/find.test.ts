import { describe, expect, it } from "vitest";
import { findMatches, keywords, mix, type Found } from "../../src/client/find/match";
import { destination, oneSlip, parsePlaces, suggest } from "../../src/client/find/suggest";
import type { FeedFile } from "../../src/client/map/read";

const file = (value: unknown): FeedFile => ({ text: JSON.stringify(value), sourceUrl: "https://source.example/", retrievedAt: "2026-12-31T00:00:00Z" });
const places = parsePlaces(file({ countries: { JP: [35, 136], SD: [15, 32], UA: [49, 32], NG: [9, 8], NE: [17, 9], ZZZ: [0, 0] } }));
const titles = (text: string) => suggest(text, places).map(({ kind, title }) => `${kind}: ${title}`);
const found = (title: string, label = "News headlines", time = 1): Found => ({
  label, item: { id: title, title, time, weight: 0, facts: [], sourceName: "Test", sourceUrl: "https://source.example/", retrievedAt: "2026-12-31T00:00:00Z", raw: {} },
});

describe("suggestions", () => {
  it("knows names as well as symbols and codes", () => {
    expect(titles("nvidia")[0]).toBe("Chart: Nvidia (NVDA)");
    expect(titles("NVDA")[0]).toBe("Chart: Nvidia (NVDA)");
    expect(titles("mon")[0]).toBe("Page: Monitor: every panel at once (MON)");
    expect(titles("crypto")[0]).toBe("Page: Crypto (CRYP)");
  });

  it("forgives one slip", () => {
    expect(titles("nvidai")).toContain("Chart: Nvidia (NVDA)");
    expect(titles("ukrane")).toContain("Map: Ukraine");
    expect([oneSlip("japan", "japna"), oneSlip("japan", "jappan"), oneSlip("japan", "jaan"), oneSlip("japan", "spain"), oneSlip("iran", "iraq")]).toEqual([true, true, false, false, false]);
  });

  it("joins a topic and a place on the map", () => {
    const [first] = suggest("earthquakes in Japan", places);
    expect(first).toEqual({ kind: "Map", title: "Earthquakes: Japan", to: "/map#lat=35.000&lon=136.000&zoom=4.50&layers=quakes" });
    expect(suggest("volcanoes", places)).toContainEqual({ kind: "Map", title: "Only Volcanoes", to: "/map#layers=volcanoes" });
  });

  it("offers a lookup for an indicator, and the live search last", () => {
    expect(titles("example[.]com")).toEqual(["Look up: example.com (Domain)", "Search: Live data for “example[.]com”"]);
    expect(titles("  ")).toEqual([]);
  });

  it("skips places without a name", () => {
    expect(places.map(({ name }) => name)).toEqual(["Japan", "Sudan", "Ukraine", "Nigeria", "Niger"]);
    expect(titles("niger").filter((title) => title.startsWith("Map"))).toEqual(["Map: Niger", "Map: Nigeria"]);
  });
});

describe("pressing Enter", () => {
  it("goes to codes and lookups first, and searches everything else", () => {
    expect(destination("MON")).toEqual({ to: "/monitor" });
    expect(destination("example.com")).toEqual({ to: "/results#example.com" });
    expect(destination("Sudan")).toEqual({ to: "/find#Sudan" });
    expect(destination("what happened in Sudan today?")).toEqual({ to: "/find#what%20happened%20in%20Sudan%20today%3F" });
  });

  it("still explains a broken indicator", () => {
    expect(destination("192.168.1.1")).toHaveProperty("problem");
    expect(destination("someone@example.com")).toHaveProperty("problem");
    expect(destination("a b c \u202e d")).toHaveProperty("problem");
  });
});

describe("matching", () => {
  const all = [found("Floods hit Sudan", "News headlines", 1), found("M 5.1 earthquake, Honshu, Japan", "Earthquakes", 3), found("Iranian navy drill", "News headlines", 2), found("Protest in Nigeria", "News headlines", 4)];
  const match = (text: string) => findMatches(all, text).items.map(({ item }) => item.title);

  it("ignores the filler in a question", () => {
    expect(keywords("What happened in Sudan today?")).toEqual(["sudan"]);
    expect(match("What happened in Sudan today?")).toEqual(["Floods hit Sudan"]);
    expect(findMatches(all, "what is happening now?")).toEqual({ items: [], partial: false });
  });

  it("finds other forms of a word, but not another country", () => {
    expect(match("earthquakes in japan")).toEqual(["M 5.1 earthquake, Honshu, Japan"]);
    expect(match("iran")).toEqual(["Iranian navy drill"]);
    expect(match("niger")).toEqual([]);
  });

  it("says when nothing has every word", () => {
    expect(findMatches(all, "sudan volcano")).toMatchObject({ partial: true, items: [{ item: { title: "Floods hit Sudan" } }] });
  });

  it("takes turns between kinds, so one cannot crowd out the rest", () => {
    const many = [...Array.from({ length: 50 }, (_, index) => found(`news ${index}`)), found("quake", "Earthquakes")];
    expect(mix(many, 4).map(({ item }) => item.title)).toEqual(["news 0", "quake", "news 1", "news 2"]);
  });
});

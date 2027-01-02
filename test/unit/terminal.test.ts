import { afterEach, describe, expect, it } from "vitest";
import { CITIES, sky } from "../../src/shared/weather";
import * as country from "../../src/client/country/data";
import { readScope } from "../../src/client/find/places";
import { parseCves, parseRules } from "../../src/client/find/remote";
import { destination, parsePlaces, suggest } from "../../src/client/find/suggest";
import { findView } from "../../src/client/lib/commands";
import { recent, remember, toggleWatched, watched } from "../../src/client/lib/saved";
import { parseRadar } from "../../src/client/map/overlay";
import { correlation, sinceShared } from "../../src/client/monitor/compare-page";
import { parseCross } from "../../src/client/monitor/data";
import * as weather from "../../src/client/weather/data";
import monitor from "../fixtures/monitor.json" with { type: "json" };
import fixtures from "../fixtures/terminal.json" with { type: "json" };

const file = (value: unknown) => ({ text: typeof value === "string" ? value : JSON.stringify(value), sourceUrl: "https://source.example/", retrievedAt: "2026-12-31T00:00:00Z" });
const places = parsePlaces(file({ countries: { JP: [35, 136], SD: [15, 32], TD: [15, 19], GB: [54, -2] } }));

describe("commands with a subject", () => {
  it("reads the view before or after the subject", () => {
    expect(findView("NVDA GP", places)?.to).toBe("/chart/NVDA");
    expect(findView("gp nvidia", places)?.to).toBe("/chart/NVDA");
    expect(findView("JAPAN DES", places)?.to).toBe("/country/JP");
    expect(findView("des JP", places)?.to).toBe("/country/JP");
    expect(findView("wetr united kingdom", places)?.to).toBe("/weather#country=GB");
    expect(findView("Rotterdam WETR", places)?.to).toBe("/weather#q=Rotterdam");
    expect(findView("spy qqq btc comp", places)?.to).toBe("/compare#SPY,QQQ,BTC");
    expect(findView("SUDAN MAP", places)?.to).toBe("/map#lat=15.000&lon=32.000&zoom=4.50");
    expect(findView("JAPAN CN", places)?.to).toBe("/find#Japan");
    expect(findView("DES Siemens", places)?.to).toBe("/find#%40Siemens");
  });

  it("leaves ordinary text alone", () => {
    for (const text of ["comp", "map of sudan floods", "spy evil comp", "des moines floods", "news cn", "SPY QQQ BTC ETH GLD SLV COMP"]) expect(findView(text, places), text).toBeNull();
  });

  it("opens a country by its name, and keeps codes and lookups first", () => {
    expect(destination("japan", places)).toEqual({ to: "/country/JP" });
    expect(destination("Japan")).toEqual({ to: "/find#Japan" });
    expect(destination("W", places)).toEqual({ to: "/watchlist" });
    // Also an ordinary short word, so two letters alone search.
    expect(destination("td", places)).toEqual({ to: "/find#td" });
    expect(suggest("japan", places)[0]).toMatchObject({ kind: "Country", to: "/country/JP" });
  });

  it("narrows a search with a sign", () => {
    expect(readScope(" @ Siemens AG ")).toEqual({ scope: "companies", text: "Siemens AG" });
    expect(readScope("Siemens")).toEqual({ scope: "all", text: "Siemens" });
    expect(suggest("!fortinet", places)).toEqual([{ kind: "Search", title: "Vulnerabilities: fortinet", to: "/find#!fortinet" }]);
    expect(destination("#Rotterdam", places)).toEqual({ to: "/find#%23Rotterdam" });
    expect(destination("@", places)).toHaveProperty("problem");
    expect(destination(">zzz", places)).toHaveProperty("problem");
    expect(suggest(">wetr", places).map(({ to }) => to)).toEqual(["/weather"]);
  });
});

describe("weather", () => {
  const row = { current: { time: "2026-12-31T17:00", temperature_2m: 4.2, weather_code: 61 }, daily: { temperature_2m_max: [6], temperature_2m_min: [-2], precipitation_sum: [null] } };

  it("ties each answer to its city, and refuses an answer of another length", () => {
    const parsed = weather.parseCities(file(CITIES.map((_, index) => (index === 1 ? {} : row))));
    expect(parsed.cities).toHaveLength(CITIES.length - 1);
    expect(parsed.missing).toEqual([CITIES[1]?.name]);
    expect(parsed.cities[0]).toMatchObject({ city: { name: "New York" }, high: 6, low: -2, rain: null });
    expect(() => weather.parseCities(file([row]))).toThrow(/could not be read/);
    expect(() => weather.parseCities(file({ error: true, reason: "Daily limit exceeded" }))).toThrow(/refused/);
  });

  it("reads a forecast from this hour on", () => {
    const { hours, days, current } = weather.parseForecast(file(fixtures.forecast));
    expect(hours[0]?.time).toBe("2026-12-31T17:00");
    expect(days[1]).toMatchObject({ day: "2027-01-01", high: 30, rain: null, sky: { text: "Clear" }, sunset: "16:39" });
    expect(sky(current.weather_code).text).toBe("Light rain");
    expect(sky(42).text).toBe("Unknown (code 42)");
    const needs = weather.degreeDays(days);
    expect([needs.heating.toFixed(1), needs.cooling.toFixed(1)]).toEqual(["16.3", "6.7"]);
  });

  it("reads places and air quality, and nothing found is not a failure", () => {
    const [first] = weather.parseFoundPlaces(file(fixtures.places)).places;
    expect(first && weather.placeSpot(first).name).toMatch(/^Rotterdam, South Holland, /);
    expect(weather.parseFoundPlaces(file({ generationtime_ms: 1 })).places).toEqual([]);
    expect(weather.parseAir(file(fixtures.air)).us_aqi).toBe(26);
    expect([weather.airWords(50), weather.airWords(51), weather.airWords(301)]).toEqual(["good", "moderate", "hazardous"]);
  });

  it("takes radar pictures only from RainViewer, half an hour apart", () => {
    const frames = parseRadar(file(fixtures.radar));
    expect(frames).toHaveLength(5);
    expect((frames[4]?.time ?? 0) - (frames[3]?.time ?? 0)).toBe(1_800_000);
    expect(frames[4]?.tiles).toMatch(/^https:\/\/tilecache\.rainviewer\.com\/v2\/radar\/[\w-]+\/512\/\{z\}\/\{x\}\/\{y\}\/2\/1_1\.png$/);
    expect(() => parseRadar(file({ ...fixtures.radar, host: "https://evil.example" }))).toThrow();
  });
});

describe("economies", () => {
  it("shows each figure with its own year", () => {
    const { rows } = country.parseEconomies(file(fixtures.economies));
    expect(rows.map(({ id }) => id)).toEqual(["US", "JP"]);
    expect(rows[0]?.cells[1]).toMatch(/^\$\d+(\.\d)?T ’\d\d$/);
    const { measures } = country.parseEconomy(file(fixtures.economy));
    expect(measures.find(({ id }) => id === "NY.GDP.MKTP.KD.ZG")?.values.map(({ year }) => year)).toEqual(["2022", "2023", "2024", "2025"]);
    expect(measures.find(({ id }) => id === "GC.DOD.TOTL.GD.ZS")?.values.some(({ value }) => value === 0)).toBe(false);
    // No rows for a place the World Bank does not cover.
    expect(country.parseEconomy(file([{ total: 0 }, null])).measures.every(({ values }) => values.length === 0)).toBe(true);
    expect([country.amount(-1234, "money"), country.amount(-0.04, "percent"), country.amount(123_400_000, "people")]).toEqual(["$-1,234", "−0.0%", "123.4 million"]);
  });

  it("leaves groups of countries out of the list", () => {
    const { countries } = country.parseCountries(file(fixtures.countries));
    expect([...countries.keys()].sort()).toEqual(["JP", "SD"]);
    expect(countries.get("JP")).toMatchObject({ capital: { name: "Tokyo", lat: 35.67 }, income: "High income" });
  });

  it("matches commodity prices to their names, and says which are missing", () => {
    const { rows, missing } = country.parseCommodities(file(fixtures.commodities));
    expect(rows.map(({ cells }) => cells.slice(0, 3))).toEqual([["Oil, Brent", "$ a barrel", "94.96"], ["Wheat", "$ a tonne", expect.stringMatching(/^19\d\.\d\d$/)]]);
    expect(rows[0]?.facts[0]).toEqual(["Average for", "2026-11"]);
    expect(missing).toContain("Copper");
  });

  it("lists releases in UTC, without speeches or daily tables", () => {
    const fed = country.parseFed(file(`\uFEFF${JSON.stringify(fixtures.calendarFed)}`));
    expect(fed.map(({ title, when }) => [title, when])).toEqual([["FOMC Meeting", "2026-12-09 19:00"], ["G.17 - Industrial Production and Capacity Utilization", "2027-01-15 14:15"]]);
    expect([country.fromWashington("2026-07-01", "2:00 p.m."), country.fromWashington("2026-07-01", "")]).toEqual(["2026-07-01 18:00", "2026-07-01"]);
    expect(country.parseUsReleases(file(fixtures.calendarUs))[0]).toMatchObject({ title: "Gross Domestic Product", when: "2027-10-28 12:30" });
    const eu = country.parseEuReleases(file(fixtures.calendarEu));
    expect(eu).toMatchObject([{ title: "Flash estimate inflation euro area", when: "2027-01-06" }]);
    const rows = country.calendarRows([...fed, ...eu], file(""), Date.UTC(2026, 11, 31));
    expect(rows.map(({ cells }) => cells[0])).toEqual(["01-15 14:15", "01-06 any time"]);
    expect(rows[1]?.cells[1]).toBe("EU: Flash estimate inflation euro area");
    expect(() => country.parseEuReleases(file("<html>"))).toThrow();
  });
});

describe("market tools", () => {
  const day = 86_400_000;
  const candles = (closes: number[], start = 0) => closes.map((close, index) => ({ time: (start + index) * day, close, high: close, low: close }));

  it("starts every line on the first day they share", () => {
    const [a, b] = sinceShared([{ symbol: "A", candles: candles([10, 20, 30]) }, { symbol: "B", candles: candles([5, 10], 1) }], 0);
    expect(a?.points).toEqual([{ time: day, value: 0 }, { time: 2 * day, value: 50 }]);
    expect(b?.points.at(-1)?.value).toBe(100);
  });

  it("measures how alike two prices move, and says when there is too little", () => {
    const ups = [100, 101, 99, 104, 103, 108, 107, 111, 109, 115, 112, 118];
    const line = (symbol: string, closes: number[]) => sinceShared([{ symbol, candles: candles(closes) }], 0)[0] ?? { symbol, points: [] };
    expect(correlation(line("A", ups), line("B", ups.map((value) => value * 3)))).toBeCloseTo(1);
    expect(correlation(line("A", ups.slice(0, 5)), line("B", ups.slice(0, 5)))).toBeNull();
  });

  it("works out currencies against each other", () => {
    const [usd, eur] = parseCross(file(monitor.rates), ["USD", "EUR"]);
    expect([usd?.cells[1], eur?.cells[2]]).toEqual(["—", "—"]);
    expect(Number(usd?.cells[2]) * Number(eur?.cells[1])).toBeCloseTo(1, 2);
  });
});

describe("outside searches", () => {
  it("shows the newest CVEs first and how many there are", () => {
    const { hits, total } = parseCves(file(fixtures.cves));
    expect(total).toBe(142);
    expect(hits.map(({ id }) => id)).toEqual(["CVE-2026-26084", "CVE-2026-22575"]);
  });

  it("does not link to anything but a web page", () => {
    const [rule] = fixtures.rules.results;
    expect(parseRules(file(fixtures.rules)).hits[0]?.outside).toMatch(/^https:\/\/www\.federalregister\.gov\//);
    expect(parseRules(file({ count: 1, results: [{ ...rule, html_url: "javascript:alert(1)" }] })).hits[0]?.outside).toBeUndefined();
    expect(parseRules(file({ count: 0 })).hits).toEqual([]);
  });
});

describe("lists kept in the browser", () => {
  afterEach(() => { recent.write([]); watched.write([]); });

  it("adds, removes and keeps each entry once", () => {
    toggleWatched({ title: "Japan", to: "/country/JP" });
    expect(watched.read()).toHaveLength(1);
    toggleWatched({ title: "Japan", to: "/country/JP" });
    expect(watched.read()).toEqual([]);
    for (let index = 0; index < 12; index++) remember({ title: `Search ${index % 10}`, to: `/find#${index % 10}` });
    expect(recent.read().map(({ title }) => title)).toEqual([1, 0, 9, 8, 7, 6, 5, 4].map((index) => `Search ${index}`));
  });
});

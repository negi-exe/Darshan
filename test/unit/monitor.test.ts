import { afterEach, describe, expect, it, vi } from "vitest";
import { COMMANDS, findCommand } from "../../src/client/lib/commands";
import { loadLayer } from "../../src/client/map/layers";
import * as map from "../../src/client/map/parse";
import type { FeedFile } from "../../src/client/map/read";
import * as data from "../../src/client/monitor/data";
import { PANELS } from "../../src/client/monitor/panels";
import { INSTRUMENTS } from "../../src/shared/markets";
import mapFixtures from "../fixtures/map.json";
import fixtures from "../fixtures/monitor.json";

const RETRIEVED = "2026-12-31T07:20:00.000Z";
const file = (value: unknown): FeedFile => ({ text: typeof value === "string" ? value : JSON.stringify(value), sourceUrl: "https://source.example/feed", retrievedAt: RETRIEVED });
const sites = file({ source: "Wikidata", retrievedAt: RETRIEVED, countries: { VE: [8, -67], FR: [47, 2] }, nuclear: [], bases: [], spaceports: [], waterways: [] });
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("commands", () => {
  it("opens codes and symbols, and leaves everything else to the search", () => {
    expect(findCommand(" mon ")).toBe("/monitor");
    expect(findCommand("?")).toBe("/help");
    expect(findCommand("nvda")).toBe("/chart/NVDA");
    for (const text of ["example.com", "8.8.8.8", "AS13335", "CVE-2024-3094", ""]) expect(findCommand(text)).toBeUndefined();
  });

  it("never gives one word two meanings, and has a code for every panel", () => {
    const words = [...COMMANDS.map(({ code }) => code), ...INSTRUMENTS.map(({ symbol }) => symbol)];
    expect(new Set(words).size).toBe(words.length);
    const paths = COMMANDS.map(({ path }): string => path);
    for (const { code } of PANELS) expect(paths).toContain(`/panel/${code}`);
  });
});

describe("prices", () => {
  it("reads every instrument it asks for", () => {
    const plain = data.parseQuotes(file(fixtures.quotes), false);
    const tokens = data.parseQuotes(file(fixtures.stockQuotes), true);
    expect([plain.problems, tokens.problems]).toEqual([[], []]);
    expect(plain.quotes.length + tokens.quotes.length).toBe(INSTRUMENTS.length);
    const [quote] = plain.quotes;
    const [last, open] = [Number(fixtures.quotes.result.ZEURZUSD.c[0]), Number(fixtures.quotes.result.ZEURZUSD.o)];
    expect(quote).toMatchObject({ last, instrument: { symbol: "EURUSD" }, retrievedAt: RETRIEVED });
    expect(quote?.percent).toBeCloseTo((last / open - 1) * 100);
  });

  it("does not show a price nobody paid, or a change on a day without trades", () => {
    const { result } = structuredClone(fixtures.quotes);
    result.XXBTZUSD.c[0] = "0.00";
    result.XETHZUSD.t[0] = 0;
    result.SOLUSD.t[0] = 1;
    const { quotes, problems } = data.parseQuotes(file({ error: [], result }), false);
    expect(problems).toEqual(["No price for BTC."]);
    const text = (symbol: string) => quotes.filter(({ instrument }) => instrument.symbol === symbol).map((quote) => data.changeText(quote).text);
    expect([text("ETH"), text("SOL")]).toEqual([["No trades"], ["1 trade"]]);
  });

  it("treats Kraken's own errors as failures, not as empty", () => {
    expect(() => data.parseQuotes(file({ error: ["EGeneral:Too many requests"] }), false)).toThrow();
    expect(() => data.parseQuotes(file({ error: ["EAPI:Rate limit exceeded"] }), false)).toThrow("fewer requests");
    expect(() => data.parseQuotes(file({ error: [], result: {} }), false)).toThrow();
    expect(() => data.parseCandles(file({ error: [], result: {} }), "SPYxUSD")).toThrow();
  });

  it("reads hourly prices", () => {
    const { candles, skipped } = data.parseCandles(file(fixtures.candles), "SPYxUSD");
    expect([candles.length, skipped]).toEqual([60, 0]);
    expect((candles[1]?.time ?? 0) - (candles[0]?.time ?? 0)).toBe(3_600_000);
  });

  it("says a token is not the share", () => {
    const [quote] = data.parseQuotes(file(fixtures.stockQuotes), true).quotes;
    expect(quote && data.quoteRow(quote).facts.at(-1)?.[1]).toContain("not the share itself");
  });

  it("reads reference rates and Treasury yields", () => {
    const rates = data.parseRates(file(fixtures.rates));
    expect(rates.map(({ id }) => id)).toEqual(["EUR", "GBP", "JPY"]);
    expect(rates[0]?.cells[4]).toMatchObject({ spark: Object.values(fixtures.rates.rates).map(({ EUR }) => EUR) });
    const yields = data.parseYields([file("<feed></feed>"), file(fixtures.yields)]);
    expect(yields?.points).toHaveLength(11);
    expect(yields?.points.at(-1)?.label).toBe("30 yr");
    expect(yields?.day).toMatch(/^2026-12-\d\d$/);
    expect(data.parseYields([file("<feed></feed>")])).toBeNull();
    expect(() => data.parseYields([file("<html>Sorry</html>")])).toThrow();
  });
});

describe("world feeds", () => {
  it("gives every item its provenance, and no contact details", () => {
    const items = [
      ...map.parseWeather(file(fixtures.weather)).items, ...map.parseVolcanoes(file(fixtures.volcanoes)).items,
      ...map.parseInternet(file(fixtures.internet), sites).items, ...map.parseLaunches(file(fixtures.launches)).items,
    ];
    const rows = [...data.parseExploited(file(fixtures.exploited)).rows, ...data.parseOutbreaks(file(fixtures.outbreaks)).rows, ...data.parseSpaceScales(file(fixtures.scales))];
    expect([items.length, rows.length]).toEqual([7, 9]);
    for (const item of [...items, ...rows]) expect(item).toMatchObject({ sourceUrl: "https://source.example/feed", retrievedAt: RETRIEVED });
    expect(JSON.stringify([items, rows])).not.toContain("PRIVATE");
  });

  it("lists a warning without an outline, but does not invent a place for it", () => {
    const [drawn, listed] = map.parseWeather(file(fixtures.weather)).items;
    expect(drawn?.at).toBeDefined();
    expect(listed).toBeDefined();
    expect(listed?.at).toBeUndefined();
  });

  it("reads a volcano's name, place and report as plain text", () => {
    const [kanlaon] = map.parseVolcanoes(file(fixtures.volcanoes)).items;
    expect(kanlaon).toMatchObject({ title: "Kanlaon (Philippines), new unrest", at: { lat: 10.4096, lon: 123.13 }, weight: 2 });
    expect(kanlaon?.facts.find(([name]) => name === "Report")?.[1]).toMatch(/^The Philippine Institute/);
    expect(map.xmlText("<a>x &lt;b&gt; &#39;&amp;amp;</a>", "a")).toBe("x <b> '&amp;");
    expect(() => map.parseVolcanoes(file("<html></html>"))).toThrow();
  });

  it("shows only countries whose newest signal is still low, and skips tiny signals", () => {
    const { items } = map.parseInternet(file(fixtures.internet), sites);
    expect(items.map(({ title, at }) => [title, at])).toEqual([["Venezuela, 60% below normal", { lat: 8, lon: -67 }]]);
  });

  it("does not show a headline's time when it is still to come", () => {
    const [row] = mapFixtures.headlines;
    const read = (date: string) => map.parseHeadlines(file(JSON.stringify({ ...row, lang: "en", title: "Earthquake hits", date }))).items[0];
    expect(read("2026-12-31T07:00:00Z")?.time).toBe(Date.parse("2026-12-31T07:00:00Z"));
    expect(read("2026-12-31T12:00:00Z")?.time).toBeUndefined();
  });

  it("marks only what appeared after the first answer as new", async () => {
    const all = fixtures.launches.results;
    let shown = all.slice(0, 1);
    vi.stubGlobal("fetch", () => Promise.resolve(new Response(JSON.stringify({ results: shown }), { headers: { "x-source-url": "https://source.example/", "x-retrieved-at": RETRIEVED } })));
    const load = () => loadLayer("launches", "7d", new AbortController().signal);
    expect((await load()).fresh.size).toBe(0);
    shown = all;
    expect([...(await load()).fresh]).toEqual([all[1]?.id]);
  });
});

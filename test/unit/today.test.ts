import { describe, expect, it } from "vitest";
import { findInstrument } from "../../src/shared/markets";
import { parseWars, townChanges } from "../../src/client/map/wars";
import type { Quote } from "../../src/client/monitor/data";
import { followed, moves, seenNow, shownUpTo } from "../../src/client/today/data";
import answer from "../fixtures/wars.json";

const AT = "2027-01-01T00:00:00.000Z";
const quote = (symbol: string, last: number): Quote => {
  const instrument = findInstrument(symbol);
  if (!instrument) throw new Error(symbol);
  return { instrument, last, change: 0, percent: 0, high: last, low: last, volume: 1, trades: 2, sourceUrl: "https://source.example/", retrievedAt: AT, raw: {} };
};
const wars = (edit: (text: string) => string = (text) => text) => parseWars({ text: edit(JSON.stringify(answer)), sourceUrl: "https://source.example/", retrievedAt: AT }).wars;

describe("towns that changed hands", () => {
  it("names them with before and after, and ignores new names, new towns and lost ones", () => {
    const [before] = wars((text) => text.replace("mark = mk.rus, marksize = 6", "mark = mk.ukr, marksize = 6").replace("[[Midtown]]", "[[Old name]]").replace("48.000\\\", long = \\\"37.000", "47.000\\\", long = \\\"37.000"));
    const [after] = wars();
    if (!before || !after) throw new Error("no war");
    expect(townChanges(before, after).map(({ name, before: was, after: is }) => [name, was, is])).toEqual([["Easttown", "held by Ukraine", "held by Russia"]]);
    expect(townChanges(after, after)).toEqual([]);
    expect(after.revisions).toEqual({ "Module:Russo-Ukrainian war overview map": 11, "Module:Russo-Ukrainian war detailed map": 12 });
  });
});

describe("prices since the last look", () => {
  it("puts followed prices first and adds only large moves of others", () => {
    const list = moves([quote("BTC", 110), quote("ETH", 102), quote("SPY", 100.5), quote("QQQ", 50), quote("NVDA", 100.05)], { BTC: 100, ETH: 100, SPY: 100, NVDA: 100 }, ["SPY", "NVDA"]);
    expect(list.map(({ quote: { instrument }, percent, followed: mine }) => [instrument.symbol, percent.toFixed(1), mine])).toEqual([["SPY", "0.5", true], ["BTC", "10.0", false]]);
  });
});

describe("what is followed", () => {
  it("reads it from the watchlist's pages and from price alerts", () => {
    const rule = { id: "1", kind: "price" as const, subject: "ETH", label: "ETH", measure: "above", threshold: 1, checkedAt: null, checkedValue: null, problem: null };
    const links = ["/chart/BTC", "/compare#SPY,BTC", "/country/JP", "/weather#q=x", "/chart/NOPE"].map((to) => ({ title: to, to }));
    expect(followed(links, { rules: [rule], hits: [], unseen: 0 })).toEqual({ symbols: ["BTC", "SPY", "ETH"], countries: ["JP"] });
  });
});

describe("what is remembered", () => {
  it("keeps what was seen before of a part that failed, with its own time", () => {
    const before = { prices: { at: "2026-12-30T00:00:00.000Z", values: { BTC: 90, ETH: 5 } }, wars: { at: "2026-12-30T00:00:00.000Z", values: { other: 1 } } };
    expect(seenNow(before, undefined, wars(), AT)).toEqual({ prices: before.prices, wars: { at: AT, values: { other: 1, "Module:Russo-Ukrainian war overview map": 11, "Module:Russo-Ukrainian war detailed map": 12 } } });
    expect(seenNow(before, [quote("BTC", 100)], undefined, AT)).toEqual({ prices: { at: AT, values: { BTC: 100, ETH: 5 } }, wars: before.wars });
    expect(seenNow(undefined, undefined, undefined, AT)).toEqual({});
  });
  it("marks nothing as read when nothing was shown", () => {
    expect(shownUpTo(undefined, undefined)).toEqual({ alertsUpTo: null, changesUpTo: null });
  });
});

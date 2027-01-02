import { z } from "zod";
import { INSTRUMENTS, type Instrument } from "../../shared/markets";
import { apiFeed, ApiError } from "../lib/api";
import { facts, utc, webLink, xmlBlocks, xmlText, type MapItem } from "../map/parse";
import { checkRows, parseJson, readFeed, unreadable, type FeedFile } from "../map/read";

export type Direction = "up" | "down" | "flat";
export interface Cell {
  text: string;
  direction?: Direction;
  /** Oldest first. */
  spark?: number[];
  /** Flashes when it changes. */
  live?: boolean;
}
export interface Row {
  id: string;
  cells: (string | Cell)[];
  title: string;
  facts: [string, string][];
  link?: string | undefined;
  /** What the source itself says it is about, shown under the title. */
  why?: string | undefined;
  /** A page in this app. */
  to?: { path: string; label: string };
  sourceUrl: string;
  retrievedAt: string;
  raw: unknown;
}
export interface Point {
  label: string;
  value: number;
}

const from = ({ sourceUrl, retrievedAt }: FeedFile) => ({ sourceUrl, retrievedAt });
const decimal = z.string().regex(/^-?\d+(\.\d+)?$/).transform(Number);

export const direction = (change: number): Direction => (change > 0 ? "up" : change < 0 ? "down" : "flat");
export const signed = (value: number, digits = 2) => `${value > 0 ? "+" : value < 0 ? "−" : ""}${Math.abs(value).toFixed(digits)}`;
export function price(value: number): string {
  const digits = value >= 20 ? 2 : value >= 0.01 ? 4 : 8;
  return value.toLocaleString("en", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

// Kraken: "c" last trade, "o" the first trade since 00:00 UTC, "t" number of trades, "h" and "l" today then last 24 hours, "v" volume.
const ticker = z.object({ c: z.tuple([decimal]).rest(z.unknown()), o: decimal, h: z.tuple([decimal, decimal]), l: z.tuple([decimal, decimal]), v: z.tuple([decimal, decimal]), t: z.tuple([z.number(), z.number()]) });
export interface Quote {
  instrument: Instrument;
  last: number;
  change: number;
  percent: number;
  high: number;
  low: number;
  volume: number;
  /** Since 00:00 UTC. With fewer than two there is no change to speak of. */
  trades: number;
  sourceUrl: string;
  retrievedAt: string;
  raw: unknown;
}
export interface Quotes {
  quotes: Quote[];
  problems: string[];
}

const krakenAnswer = z.object({ error: z.array(z.string()), result: z.record(z.string(), z.unknown()).optional() });
/** Kraken reports failures inside a normal answer. */
function krakenResult(file: FeedFile): Record<string, unknown> {
  const { error, result } = parseJson(file.text, krakenAnswer);
  if (error.some((code) => code.includes("Rate limit"))) throw new ApiError("server", "Kraken asked for fewer requests. Prices will be tried again shortly.");
  if (!result || error.length > 0) throw new ApiError("server", "Kraken could not answer.");
  return result;
}

export function parseQuotes(file: FeedFile, token: boolean): Quotes {
  const result = krakenResult(file);
  const missing: string[] = [];
  const quotes = INSTRUMENTS.filter((instrument) => instrument.token === token).flatMap((instrument): Quote[] => {
    const row = ticker.safeParse(result[instrument.pair]);
    // Kraken gives 0 for a token nobody has traded yet. That is not a price.
    if (!row.success || row.data.c[0] <= 0) {
      missing.push(instrument.symbol);
      return [];
    }
    const { c: [last], o, h, l, v, t } = row.data;
    return [{ instrument, last, change: last - o, percent: o === 0 ? 0 : (last / o - 1) * 100, high: h[1], low: l[1], volume: v[1], trades: t[0], ...from(file), raw: result[instrument.pair] }];
  });
  if (quotes.length === 0) throw unreadable();
  return { quotes, problems: missing.length > 0 ? [`No price for ${missing.join(", ")}.`] : [] };
}

export async function loadQuotes(signal: AbortSignal): Promise<Quotes> {
  const parts = await Promise.allSettled([
    apiFeed("/api/map/quotes", signal).then(readFeed).then((file) => parseQuotes(file, false)),
    apiFeed("/api/map/stock-quotes", signal).then(readFeed).then((file) => parseQuotes(file, true)),
  ]);
  signal.throwIfAborted();
  const good = parts.flatMap((part) => (part.status === "fulfilled" ? [part.value] : []));
  const failed = parts.flatMap((part, index) => (part.status === "rejected" ? [{ index, error: part.reason as unknown }] : []));
  if (good.length === 0) throw failed[0]?.error;
  return {
    quotes: good.flatMap((part) => part.quotes),
    problems: [...good.flatMap((part) => part.problems), ...failed.map(({ index, error }) => `${index === 0 ? "Currencies and crypto are" : "Shares and funds are"} missing. ${error instanceof ApiError ? error.message : ""}`.trim())],
  };
}

/** Today's change, or that there is none to give. */
export const changeText = ({ percent, trades }: Quote): { text: string; direction: Direction } =>
  trades > 1 ? { text: `${signed(percent)}%`, direction: direction(percent) } : { text: trades === 1 ? "1 trade" : "No trades", direction: "flat" };

export function quoteRow(quote: Quote): Row {
  const { instrument, last, change, high, low } = quote;
  return {
    id: instrument.symbol,
    title: instrument.name,
    cells: [instrument.symbol, instrument.name, { text: price(last), live: true }, changeText(quote), price(high), price(low)],
    facts: facts(
      ["Change since the first trade today", quote.trades > 1 && signed(change, last >= 20 ? 2 : 4)], ["Trades since 00:00 UTC", quote.trades === 0 ? "None, so this is an older price" : quote.trades.toLocaleString("en")], ["24-hour volume", quote.volume.toLocaleString("en", { maximumFractionDigits: 2 })],
      ["What this is", instrument.token && `A token on Kraken that follows ${instrument.symbol}. It is not the share itself, and its price can differ from the exchange’s`],
    ),
    to: { path: `/chart/${instrument.symbol}`, label: `Chart ${instrument.symbol}` },
    sourceUrl: quote.sourceUrl, retrievedAt: quote.retrievedAt, raw: quote.raw,
  };
}

export interface Candle {
  time: number;
  high: number;
  low: number;
  close: number;
}
const candle = z.tuple([z.number(), decimal, decimal, decimal, decimal]).rest(z.unknown());
export function parseCandles(file: FeedFile, pair: string): { candles: Candle[]; skipped: number; sourceUrl: string; retrievedAt: string } {
  const { rows, skipped } = checkRows(z.array(z.unknown()).catch([]).parse(krakenResult(file)[pair]), candle);
  if (rows.length === 0) throw unreadable();
  return { candles: rows.map(([time, , high, low, close]) => ({ time: time * 1_000, high, low, close })), skipped, ...from(file) };
}

/** What one of each currency buys of the others, from rates against the dollar. */
export function parseCross(file: FeedFile, codes: readonly string[]): Row[] {
  const [day, rowOf] = Object.entries(parseJson(file.text, rates).rates).sort(([a], [b]) => b.localeCompare(a))[0] ?? [];
  if (!day || !rowOf) return [];
  const perDollar = (code: string) => (code === "USD" ? 1 : rowOf[code]);
  return codes.flatMap((code): Row[] => {
    const own = perDollar(code);
    if (!own) return [];
    const cells = codes.map((other) => { const rate = perDollar(other); return other === code ? "—" : rate === undefined ? "None" : (rate / own).toLocaleString("en", { minimumSignificantDigits: 4, maximumSignificantDigits: 4 }); });
    return [{ id: code, title: `One ${currencyName.of(code) ?? code} buys`, cells: [code, ...cells], facts: [["Day", day], ...codes.flatMap((other, index): [string, string][] => (other === code ? [] : [[other, cells[index] ?? ""]]))], ...from(file), raw: { day, perDollar: own } }];
  });
}

const rates = z.object({ base: z.literal("USD"), rates: z.record(z.string().regex(/^\d{4}-\d\d-\d\d$/), z.record(z.string(), z.number())) });
const currencyName = new Intl.DisplayNames(["en"], { type: "currency" });
/** One row for each currency, with about a month of daily rates. */
export function parseRates(file: FeedFile): Row[] {
  const days = Object.entries(parseJson(file.text, rates).rates).sort(([a], [b]) => a.localeCompare(b));
  const newest = days.at(-1);
  if (!newest) return [];
  return Object.keys(newest[1]).sort().flatMap((code): Row[] => {
    const series = days.flatMap(([day, row]) => (row[code] === undefined ? [] : [{ day, value: row[code] }]));
    const [last, before, first] = [series.at(-1), series.at(-2), series[0]];
    if (!last || !before || !first) return [];
    const [daily, monthly] = [(last.value / before.value - 1) * 100, (last.value / first.value - 1) * 100];
    return [{
      id: code, title: `Dollar in ${currencyName.of(code) ?? code}`,
      cells: [code, currencyName.of(code) ?? code, price(last.value), { text: `${signed(daily)}%`, direction: direction(daily) }, { text: `${signed(monthly)}%`, spark: series.map(({ value }) => value) }],
      facts: facts(["Rate for", last.day], ["Compared with", `${before.day} and ${first.day}`]),
      ...from(file), raw: Object.fromEntries(series.slice(-5).map(({ day, value }) => [day, value])),
    }];
  });
}

const TERMS = [["1MONTH", "1 mo"], ["3MONTH", "3 mo"], ["6MONTH", "6 mo"], ["1YEAR", "1 yr"], ["2YEAR", "2 yr"], ["3YEAR", "3 yr"], ["5YEAR", "5 yr"], ["7YEAR", "7 yr"], ["10YEAR", "10 yr"], ["20YEAR", "20 yr"], ["30YEAR", "30 yr"]] as const;
export interface Yields {
  day: string;
  rows: Row[];
  points: Point[];
}
/** US Treasury par yields. A new month's file starts empty, so last month's is read too. */
export function parseYields(files: FeedFile[]): Yields | null {
  const days = files
    .flatMap((file) => {
      if (!file.text.includes("<feed")) throw unreadable();
      return xmlBlocks(file.text, "m:properties").map((block) => ({ file, day: (xmlText(block, "d:NEW_DATE") ?? "").slice(0, 10), value: (term: string) => Number(xmlText(block, `d:BC_${term}`) || NaN) }));
    })
    .filter(({ day }) => /^\d{4}-\d\d-\d\d$/.test(day))
    .sort((a, b) => a.day.localeCompare(b.day));
  const [last, before, first] = [days.at(-1), days.at(-2), days[0]];
  if (!last || !before || !first) return null;
  const rows = TERMS.flatMap(([term, label]): Row[] => {
    const now = last.value(term);
    if (Number.isNaN(now)) return [];
    const series = days.map((day) => day.value(term)).filter((value) => !Number.isNaN(value));
    const points = Math.round((now - before.value(term)) * 100);
    return [{
      id: term, title: `US Treasury, ${label}`,
      cells: [label, `${now.toFixed(2)}%`, { text: `${signed(points, 0)} bp`, direction: direction(points) }, { text: `${signed(Math.round((now - (series[0] ?? now)) * 100), 0)} bp`, spark: series }],
      facts: facts(["Rate for", last.day], ["Compared with", `${before.day} and ${first.day}`]),
      ...from(last.file), raw: { date: last.day, [`BC_${term}`]: now },
    }];
  });
  return { day: last.day, rows, points: rows.map((row) => ({ label: row.cells[0] as string, value: last.value(row.id) })) };
}

const exploited = z.object({ cveID: z.string().regex(/^CVE-\d{4}-\d{4,}$/), vendorProject: z.string(), product: z.string(), vulnerabilityName: z.string(), dateAdded: z.string(), shortDescription: z.string(), dueDate: z.string(), knownRansomwareCampaignUse: z.string() });
export function parseExploited(file: FeedFile): { rows: Row[]; skipped: number; total: number } {
  const { vulnerabilities } = parseJson(file.text, z.object({ vulnerabilities: z.array(z.unknown()) }));
  const { rows, skipped } = checkRows(vulnerabilities, exploited);
  return {
    skipped, total: rows.length,
    rows: rows.sort((a, b) => b.dateAdded.localeCompare(a.dateAdded)).map((row) => ({
      id: row.cveID, title: row.vulnerabilityName, cells: [row.dateAdded, row.cveID, row.product.startsWith(row.vendorProject) ? row.product : `${row.vendorProject} ${row.product}`],
      facts: facts(["What it is", row.shortDescription], ["US agencies must fix by", row.dueDate], ["Used in ransomware", row.knownRansomwareCampaignUse]),
      link: `https://nvd.nist.gov/vuln/detail/${row.cveID}`, ...from(file), raw: row,
    })),
  };
}

const outbreak = z.object({ Title: z.string(), OverrideTitle: z.string().nullable(), UseOverrideTitle: z.boolean(), PublicationDateAndTime: z.string(), ItemDefaultUrl: z.string().regex(/^\/[\w-]+$/) });
export function parseOutbreaks(file: FeedFile): { rows: Row[]; skipped: number } {
  const { rows, skipped } = checkRows(parseJson(file.text, z.object({ value: z.array(z.unknown()) })).value, outbreak);
  return {
    skipped,
    rows: rows.map((row) => {
      const title = (row.UseOverrideTitle && row.OverrideTitle ? row.OverrideTitle : row.Title).trim();
      const link = `https://www.who.int/emergencies/disease-outbreak-news/item${row.ItemDefaultUrl}`;
      return { id: row.ItemDefaultUrl, title, cells: [row.PublicationDateAndTime.slice(0, 10), title], facts: [], link, ...from(file), raw: row };
    }),
  };
}

const level = z.object({ Scale: z.string().nullable(), Text: z.string().nullable() });
const scales = z.record(z.string(), z.object({ DateStamp: z.string(), TimeStamp: z.string(), R: level, S: level, G: level }));
const SCALES = [["R", "Radio blackouts"], ["S", "Solar radiation storm"], ["G", "Geomagnetic storm"]] as const;
/** NOAA's scales run from 0 (none) to 5 (extreme). "0" is now, "1" to "3" the next days. */
export function parseSpaceScales(file: FeedFile): Row[] {
  const data = parseJson(file.text, scales);
  const [now, tomorrow] = [data["0"], data["2"]];
  if (!now) throw unreadable();
  return SCALES.map(([key, label]) => {
    const shown = (part: z.infer<typeof level> | undefined) => (part?.Scale ? `${key}${part.Scale} ${part.Text ?? ""}`.trim() : "Not given");
    return { id: key, title: label, cells: [label, shown(now[key]), shown(tomorrow?.[key])], facts: facts(["Measured", `${now.DateStamp} ${now.TimeStamp} UTC`]), link: "https://www.swpc.noaa.gov/noaa-scales-explanation", ...from(file), raw: { now: now[key], tomorrow: tomorrow?.[key] } };
  });
}
export function parseKp(file: FeedFile): Point[] {
  const { rows } = checkRows(parseJson(file.text, z.array(z.unknown())), z.object({ time_tag: z.string(), Kp: z.number() }));
  return rows.map((row) => ({ label: `${new Date(utc(row.time_tag)).toISOString().slice(5, 16).replace("T", " ")} UTC`, value: row.Kp }));
}

/** Rows for things that are also on the map. */
export function itemRow(item: MapItem, cells: Row["cells"], layer?: string): Row {
  return {
    id: item.id, title: item.title, cells, facts: item.facts, link: webLink(item.link),
    ...(item.at && layer ? { to: { path: `/map#lat=${item.at.lat.toFixed(3)}&lon=${item.at.lon.toFixed(3)}&zoom=5.00&layers=${layer}`, label: "Show on the map" } } : {}),
    sourceUrl: item.sourceUrl, retrievedAt: item.retrievedAt, raw: item.raw,
  };
}

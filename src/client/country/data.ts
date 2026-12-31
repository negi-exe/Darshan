import { queryOptions } from "@tanstack/react-query";
import { z } from "zod";
import { COMMODITIES, ECONOMY_MEASURES, WORLD_MEASURES, type Unit } from "../../shared/economy";
import { apiFeed } from "../lib/api";
import { facts, xmlText } from "../map/parse";
import { checkRows, parseJson, readFeed, unreadable, type FeedFile } from "../map/read";
import { direction, price, signed, type Row } from "../monitor/data";

const from = ({ sourceUrl, retrievedAt }: FeedFile) => ({ sourceUrl, retrievedAt });

const row = z.object({ indicator: z.object({ id: z.string() }), country: z.object({ id: z.string(), value: z.string() }), date: z.string(), value: z.number().nullable() });
/** World Bank answers are [page details, rows]. Rows are null when it has nothing for the country. */
const bank = z.tuple([z.object({ total: z.number() }), z.array(z.unknown()).nullish()]);
const bankRows = (file: FeedFile) => checkRows(parseJson(file.text, bank)[1] ?? [], row);

export function amount(value: number, unit: Unit): string {
  if (unit === "percent") return `${signed(value, 1).replace("+", "")}%`;
  const [size, word] = ([[1e12, " trillion"], [1e9, " billion"], [1e6, " million"]] as const).find(([limit]) => Math.abs(value) >= limit) ?? [1, ""];
  return `${unit === "money" ? "$" : ""}${(value / size).toLocaleString("en", { maximumFractionDigits: size === 1 ? 0 : 1 })}${word}`;
}

export interface Measure {
  id: string;
  name: string;
  unit: Unit;
  /** Oldest first. */
  values: { year: string; value: number }[];
}
export function parseEconomy(file: FeedFile) {
  const { rows, skipped } = bankRows(file);
  const measures = Object.entries(ECONOMY_MEASURES).map(([id, { name, unit }]): Measure => ({
    id, name, unit, values: rows.flatMap(({ indicator, date, value }) => (indicator.id === id && value !== null ? [{ year: date, value }] : [])).sort((a, b) => a.year.localeCompare(b.year)),
  }));
  return { measures, skipped, ...from(file) };
}

const link = (id: string, country: string) => `https://data.worldbank.org/indicator/${id}?locations=${country}`;
/** The newest figure of each kind for each country. Years differ, so each figure carries its own. */
export function parseEconomies(file: FeedFile): { rows: Row[]; skipped: number } {
  const { rows, skipped } = bankRows(file);
  const countries = new Map(rows.map(({ country }) => [country.id, country.value]));
  const newest = (code: string, id: string) => rows.filter(({ indicator, country, value }) => indicator.id === id && country.id === code && value !== null).sort((a, b) => b.date.localeCompare(a.date))[0];
  const listed = [...countries].map(([code, name]) => ({ code, name, figures: Object.keys(WORLD_MEASURES).map((id) => ({ id, newest: newest(code, id) })) }));
  const gdp = (entry: (typeof listed)[number]) => entry.figures[0]?.newest?.value ?? 0;
  return {
    skipped,
    rows: listed.sort((a, b) => gdp(b) - gdp(a)).map(({ code, name, figures }) => ({
      id: code, title: name,
      cells: [name, ...figures.map(({ id, newest: figure }) => (figure ? `${amount(figure.value ?? 0, ECONOMY_MEASURES[id]?.unit ?? "percent").replace(" trillion", "T").replace(" billion", "B")} ’${figure.date.slice(2)}` : "None"))],
      facts: figures.map(({ id, newest: figure }) => [WORLD_MEASURES[id] ?? id, figure ? `${amount(figure.value ?? 0, ECONOMY_MEASURES[id]?.unit ?? "percent")} in ${figure.date}` : "No figure in the last four years"]),
      link: link("NY.GDP.MKTP.CD", code), to: { path: `/country/${code}`, label: `More about ${name}` }, ...from(file), raw: figures.map(({ newest: figure }) => figure),
    })),
  };
}

const country = z.object({ iso2Code: z.string(), name: z.string(), region: z.object({ value: z.string() }), incomeLevel: z.object({ value: z.string() }), capitalCity: z.string(), longitude: z.string(), latitude: z.string() });
export interface Country {
  code: string;
  name: string;
  region: string;
  income: string;
  capital: { name: string; lat: number; lon: number } | undefined;
}
export function parseCountries(file: FeedFile): { countries: Map<string, Country>; sourceUrl: string; retrievedAt: string } {
  const { rows } = checkRows(parseJson(file.text, bank)[1] ?? [], country);
  // Groups such as "Arab World" are in the same list, with the region "Aggregates".
  const list = rows.filter(({ region }) => region.value !== "Aggregates").map((entry): [string, Country] => [entry.iso2Code, {
    code: entry.iso2Code, name: entry.name, region: entry.region.value.trim(), income: entry.incomeLevel.value,
    capital: entry.capitalCity && entry.latitude && entry.longitude ? { name: entry.capitalCity, lat: Number(entry.latitude), lon: Number(entry.longitude) } : undefined,
  }]);
  if (list.length === 0) throw unreadable();
  return { countries: new Map(list), ...from(file) };
}

const sdmx = z.object({
  data: z.object({
    dataSets: z.tuple([z.object({ series: z.record(z.string(), z.object({ observations: z.record(z.string(), z.array(z.unknown())) })) })]).rest(z.unknown()),
    structures: z.tuple([z.object({ dimensions: z.object({ series: z.array(z.object({ id: z.string(), values: z.array(z.object({ id: z.string().optional() })) })), observation: z.tuple([z.object({ values: z.array(z.object({ value: z.string() })) })]) }) })]).rest(z.unknown()),
  }),
});
export function parseCommodities(file: FeedFile): { rows: Row[]; missing: string[] } {
  const { dataSets: [{ series }], structures: [{ dimensions }] } = parseJson(file.text, sdmx).data;
  const place = dimensions.series.findIndex(({ id }) => id === "INDICATOR");
  const [ids, months] = [dimensions.series[place]?.values ?? [], dimensions.observation[0].values];
  const found = new Map(Object.entries(series).map(([key, { observations }]) => [
    ids[Number(key.split(":")[place])]?.id,
    Object.entries(observations).flatMap(([at, [value]]) => {
      const [month, number] = [months[Number(at)]?.value.replace("-M", "-"), Number(value)];
      return month && value != null && Number.isFinite(number) ? [{ month, value: number }] : [];
    }).sort((a, b) => a.month.localeCompare(b.month)),
  ]));
  const missing: string[] = [];
  const rows = COMMODITIES.flatMap(({ id, name, unit }): Row[] => {
    const values = found.get(id) ?? [];
    const [last, before, first] = [values.at(-1), values.at(-2), values[0]];
    if (!last || !before || !first) {
      missing.push(name);
      return [];
    }
    const [monthly, yearly] = [(last.value / before.value - 1) * 100, (last.value / first.value - 1) * 100];
    return [{
      id, title: `${name}, ${unit}`,
      cells: [name, unit, price(last.value), { text: `${signed(monthly, 1)}%`, direction: direction(monthly) }, { text: `${signed(yearly, 1)}%`, direction: direction(yearly), spark: values.map(({ value }) => value) }],
      facts: facts(["Average for", last.month], ["Compared with", `${before.month} and ${first.month}`]), ...from(file), raw: values,
    }];
  });
  if (rows.length === 0) throw unreadable();
  return { rows, missing };
}

interface Release {
  id: string;
  title: string;
  /** UTC. Only the day when the source gives no time. */
  when: string;
  who: string;
  link: string;
  raw: unknown;
}
const fed = z.object({ events: z.array(z.object({ title: z.string(), type: z.string(), month: z.string(), days: z.string(), time: z.string().default(""), link: z.string().optional() }).or(z.unknown().transform(() => null))) });
/** Speeches and hearings are left out: they are about people. So are the daily and weekly tables, which would hide the rest. */
const fedKept = (type: string, title: string) => type === "FOMC" || type === "Beige" || (type === "Stat" && /^(?:G\.17|G\.19|Z\.1)\b/.test(title));
const easternHours = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "2-digit", hourCycle: "h23" });
/** "2:00 p.m." in Washington to UTC. */
export function fromWashington(day: string, time: string): string {
  const [, hour, minute, half] = /^(\d{1,2}):(\d\d) ([ap])\.m\.$/.exec(time.trim()) ?? [];
  if (!hour || !minute) return day;
  const clock = (Number(hour) % 12) + (half === "p" ? 12 : 0);
  const guess = Date.parse(`${day}T${String(clock).padStart(2, "0")}:${minute}:00Z`);
  const behind = (clock - Number(easternHours.format(guess)) + 24) % 24;
  return new Date(guess + behind * 3_600_000).toISOString().slice(0, 16).replace("T", " ");
}
export function parseFed(file: FeedFile): Release[] {
  return parseJson(file.text.replace(/^\uFEFF/, ""), fed).events.flatMap((event) => (event && fedKept(event.type, event.title) && /^\d{4}-\d\d$/.test(event.month) ? event.days.split(",").flatMap((text): Release[] => {
    const day = `${event.month}-${text.trim().padStart(2, "0")}`;
    const title = xmlText(`<t>${event.title}</t>`, "t") ?? event.title;
    return /^\d{4}-\d\d-\d\d$/.test(day) ? [{ id: `fed ${day} ${title}`, title, when: fromWashington(day, event.time), who: "US Federal Reserve", link: "https://www.federalreserve.gov/newsevents/calendar.htm", raw: event }] : [];
  }) : []));
}
export function parseUsReleases(file: FeedFile): Release[] {
  const releases = parseJson(file.text.replace(/^\uFEFF/, ""), z.record(z.string(), z.object({ release_dates: z.array(z.string()) }).or(z.unknown().transform(() => null))));
  return Object.entries(releases).flatMap(([title, entry]) => [...new Set(entry?.release_dates ?? [])].flatMap((time): Release[] => {
    const at = Date.parse(time);
    return Number.isNaN(at) ? [] : [{ id: `bea ${time} ${title}`, title, when: new Date(at).toISOString().slice(0, 16).replace("T", " "), who: "US Bureau of Economic Analysis", link: "https://www.bea.gov/news/schedule", raw: { title, time } }];
  }));
}
/** Eurostat's list has thousands of entries, so only its main indicators are kept. */
export function parseEuReleases(file: FeedFile): Release[] {
  const events = file.text.replace(/\r?\n[ \t]/g, "").match(/BEGIN:VEVENT[\s\S]*?END:VEVENT/g);
  if (!events) throw unreadable();
  const field = (event: string, name: string) => new RegExp(`^${name}[^:\\r\\n]*:(.*?)\\r?$`, "m").exec(event)?.[1]?.replace(/\\([,;\\])/g, "$1").trim();
  return events.flatMap((event): Release[] => {
    const [title, date, kind] = [field(event, "SUMMARY"), field(event, "DTSTART"), field(event, "X-CATEGORY")];
    const day = date?.replace(/^(\d{4})(\d\d)(\d\d).*$/, "$1-$2-$3");
    return title && day && kind?.includes("Euro indicators") ? [{ id: `eu ${day} ${title}`, title, when: day, who: "Eurostat", link: "https://ec.europa.eu/eurostat/news/release-calendar", raw: { title, date, kind } }] : [];
  });
}
export function calendarRows(releases: Release[], file: FeedFile, now: number): Row[] {
  const [today, end] = [now, now + 45 * 86_400_000].map((time) => new Date(time).toISOString().slice(0, 10));
  return releases.filter(({ when }) => when.slice(0, 10) >= (today ?? "") && when.slice(0, 10) <= (end ?? "")).map(({ id, title, when, who, link: page, raw }) => ({
    id, title, cells: [when.length > 10 ? when.slice(5) : `${when.slice(5)} any time`, `${who === "Eurostat" ? "EU" : "US"}: ${title}`, who], facts: facts(["Published by", who], [when.length > 10 ? "Time, UTC" : "Day", when]), link: page, ...from(file), raw,
  }));
}

const DAY = 24 * 3_600_000;
export const countriesQuery = queryOptions({ queryKey: ["countries"], queryFn: async ({ signal }) => parseCountries(await readFeed(await apiFeed("/api/map/countries", signal))), staleTime: DAY, retry: false });
export const economyQuery = (code: string) => queryOptions({ queryKey: ["economy", code], queryFn: async ({ signal }) => parseEconomy(await readFeed(await apiFeed(`/api/map/economy?country=${encodeURIComponent(code)}`, signal))), staleTime: DAY, retry: false });

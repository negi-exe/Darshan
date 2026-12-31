import { queryOptions, useQuery } from "@tanstack/react-query";
import { INSTRUMENTS, type MarketGroup } from "../../shared/markets";
import { apiFeed } from "../lib/api";
import type { FeedId } from "../../shared/map";
import { quotesQuery } from "../lib/queries";
import { file, finish, loadHeadlines, loadInternet, type LayerData } from "../map/layers";
import * as parse from "../map/parse";
import type { MapItem } from "../map/parse";
import { readFeed } from "../map/read";
import { calendarRows, parseCommodities, parseEconomies, parseEuReleases, parseFed, parseUsReleases } from "../country/data";
import { Chart } from "./chart";
import * as data from "./data";
import type { Row } from "./data";

export interface PanelView {
  rows: Row[];
  problems: string[];
  /** Shown above the table. */
  chart?: React.ReactNode;
  /** What an empty table means. */
  empty: string;
}
export interface PanelState {
  view: PanelView | undefined;
  error: Error | null;
  isFetching: boolean;
  updatedAt: number;
  retry: () => void;
}
export interface Panel {
  code: string;
  title: string;
  group: "markets" | "world";
  /** "wide" takes the space left over. "fullOnly" shows only on the panel's own page. */
  columns: { name: string; numeric?: boolean; wide?: boolean; fullOnly?: boolean }[];
  about: string;
  credit: { text: string; url: string };
  useData: () => PanelState;
}

function live<T>(key: string, minutes: number, load: (signal: AbortSignal) => Promise<T>) {
  return queryOptions({
    queryKey: ["panel", key],
    queryFn: ({ signal }) => load(signal),
    staleTime: minutes * 60_000,
    refetchInterval: minutes * 60_000,
    refetchOnWindowFocus: true,
    retry: false,
  });
}
/** Also used by the live search and by a CVE's page. */
export const exploitedQuery = live("exploited", 60, async (signal) => data.parseExploited(await file("exploited", signal)));
export const outbreaksQuery = live("outbreaks", 60, async (signal) => data.parseOutbreaks(await file("outbreaks", signal)));

/** Ties what a panel loads to how it is shown, without losing the type in between. */
function source<T>(options: ReturnType<typeof live<T>>, show: (value: T) => PanelView): () => PanelState {
  return function useData() {
    const query = useQuery(options);
    return { view: query.data === undefined ? undefined : show(query.data), error: query.error, isFetching: query.isFetching, updatedAt: query.dataUpdatedAt, retry: () => void query.refetch() };
  };
}

const KRAKEN = { text: "Kraken public market data", url: "https://docs.kraken.com/" };
const QUOTE_COLUMNS = [{ name: "Symbol" }, { name: "Name", wide: true }, { name: "Last", numeric: true }, { name: "Today", numeric: true }, { name: "24h high", numeric: true, fullOnly: true }, { name: "24h low", numeric: true, fullOnly: true }];
function quotes(code: string, title: string, group: MarketGroup, about: string): Panel {
  const symbols = new Set(INSTRUMENTS.filter((instrument) => instrument.group === group).map(({ symbol }) => symbol));
  return {
    code, title, group: "markets", columns: QUOTE_COLUMNS, about: `${about} "Today" is the change since the first trade after 00:00 UTC. Checked every 20 seconds.`, credit: KRAKEN,
    useData: function useQuotes() {
      const query = useQuery(quotesQuery);
      const rows = query.data?.quotes.filter(({ instrument }) => symbols.has(instrument.symbol)).map(data.quoteRow);
      const problems = query.data?.problems ?? [];
      return {
        // With no rows at all, the prices failed: these markets are never empty.
        view: rows && rows.length > 0 ? { rows, problems, empty: "" } : undefined,
        error: query.error ?? (rows?.length === 0 ? new Error(problems.join(" ")) : null),
        isFetching: query.isFetching, updatedAt: query.dataUpdatedAt, retry: () => void query.refetch(),
      };
    },
  };
}

const one = (feed: FeedId, signal: AbortSignal) => file(feed, signal);
const skippedNote = (skipped: number) => finish([{ items: [], skipped }]).problems;
const clock = (time: number | undefined) => (time === undefined ? "" : new Date(time).toISOString().slice(5, 16).replace("T", " "));
const newest = (a: MapItem, b: MapItem) => (b.time ?? 0) - (a.time ?? 0);
const value = (item: MapItem, label: string) => item.facts.find(([name]) => name === label)?.[1] ?? "";

async function loadAlerts(signal: AbortSignal): Promise<LayerData> {
  const parts = [
    { name: "Disaster alerts", load: async () => parse.parseDisasters(await one("disasters", signal)), least: 2, layer: "disasters" },
    { name: "Earthquakes", load: async () => parse.parseQuakes(await one("quakes-week", signal)), least: 1, layer: "quakes" },
    { name: "Volcanoes", load: async () => parse.parseVolcanoes(await one("volcanoes", signal)), least: 2, layer: "volcanoes" },
    { name: "Weather warnings", load: async () => parse.parseWeather(await one("weather-us", signal)), least: 2, layer: "weather" },
  ];
  const results = await Promise.allSettled(parts.map(({ load }) => load()));
  signal.throwIfAborted();
  const failed = results.flatMap((result, index) => (result.status === "rejected" ? [{ name: parts[index]?.name ?? "", error: result.reason as unknown }] : []));
  if (failed.length === parts.length) throw failed[0]?.error;
  return finish(
    results.flatMap((result, index) => {
      const part = parts[index];
      return result.status === "fulfilled" && part ? [{ skipped: result.value.skipped, items: result.value.items.filter((item) => item.weight >= part.least).map((item) => ({ ...item, id: `${part.layer} ${item.id}` })) }] : [];
    }),
    failed.length > 0 ? [`Missing: ${failed.map(({ name }) => name.toLowerCase()).join(", ")}.`] : [],
  );
}

async function loadCalendar(signal: AbortSignal): Promise<{ rows: Row[]; problems: string[] }> {
  const parts = [{ feed: "calendar-fed", name: "US Federal Reserve", read: parseFed }, { feed: "calendar-us", name: "US Bureau of Economic Analysis", read: parseUsReleases }, { feed: "calendar-eu", name: "Eurostat", read: parseEuReleases }] as const;
  const results = await Promise.allSettled(parts.map(async ({ feed, read }) => {
    const answer = await one(feed, signal);
    return calendarRows(read(answer), answer, Date.now());
  }));
  signal.throwIfAborted();
  const failed = results.flatMap((result, index) => (result.status === "rejected" ? [{ name: parts[index]?.name ?? "", error: result.reason as unknown }] : []));
  if (failed.length === parts.length) throw failed[0]?.error;
  const when = (row: Row) => row.facts.at(-1)?.[1] ?? "";
  return {
    rows: results.flatMap((result) => (result.status === "fulfilled" ? result.value : [])).sort((a, b) => when(a).localeCompare(when(b))),
    problems: failed.length > 0 ? [`Missing: ${failed.map(({ name }) => name).join(", ")}.`] : [],
  };
}

const CROSS = ["USD", "EUR", "GBP", "JPY", "CHF", "CNY", "INR", "CAD", "AUD"];

const movers: Panel = {
  code: "MOST", title: "Biggest moves today", group: "markets", columns: QUOTE_COLUMNS, credit: KRAKEN,
  about: "The 15 prices here that have moved most since 00:00 UTC, up or down. Only the symbols Darshan follows, not a whole market.",
  useData: function useMovers() {
    const query = useQuery(quotesQuery);
    const moved = query.data?.quotes.filter(({ trades }) => trades > 1).sort((a, b) => Math.abs(b.percent) - Math.abs(a.percent)).slice(0, 15);
    return { view: moved ? { rows: moved.map(data.quoteRow), problems: query.data?.problems ?? [], empty: "Nothing here has traded twice since 00:00 UTC." } : undefined, error: query.error, isFetching: query.isFetching, updatedAt: query.dataUpdatedAt, retry: () => void query.refetch() };
  },
};

export const PANELS: readonly Panel[] = [
  movers,
  quotes("WEI", "World funds", "funds", "Tokens that follow large funds, as a stand-in for stock indexes. They trade when exchanges are closed, so prices can differ."),
  quotes("FX", "Currencies", "currencies", "Live exchange rates on Kraken."),
  quotes("CMDT", "Metals", "metals", "Gold tokens, and tokens that follow metal funds. Oil has no free live source."),
  quotes("CRYP", "Crypto", "crypto", "Prices on Kraken, in dollars."),
  {
    code: "GOVT", title: "US Treasury yields", group: "markets",
    columns: [{ name: "Term" }, { name: "Yield", numeric: true }, { name: "1 day", numeric: true }, { name: "Since last month began", numeric: true }],
    about: "Daily par yields, published after US markets close. 100 bp (basis points) is one percentage point.",
    credit: { text: "US Department of the Treasury", url: "https://home.treasury.gov/policy-issues/financing-the-government/interest-rate-statistics" },
    useData: source(live("yields", 60, async (signal) => data.parseYields(await Promise.all([one("yields-previous", signal), one("yields", signal)]))), (yields) => ({
      rows: yields?.rows ?? [], problems: [], empty: "The Treasury has published no yields for this month or last.",
      chart: yields ? <Chart points={yields.points} kind="line" height={90} name={`Yield by term, ${yields.day}. Terms are evenly spaced`} format={(number) => `${number.toFixed(2)}%`} /> : undefined,
    })),
  },
  {
    code: "ECB", title: "Dollar reference rates", group: "markets",
    columns: [{ name: "Code" }, { name: "Currency", wide: true, fullOnly: true }, { name: "Per dollar", numeric: true }, { name: "1 day", numeric: true }, { name: "5 weeks", numeric: true }],
    about: "What one dollar buys. European Central Bank rates, once each working day.",
    credit: { text: "European Central Bank, through Frankfurter", url: "https://frankfurter.dev/v1/" },
    useData: source(live("rates", 60, async (signal) => data.parseRates(await one("fx-rates", signal))), (rows) => ({ rows, problems: [], empty: "No rates have been published in the last five weeks." })),
  },
  {
    code: "FXC", title: "Currency table", group: "markets",
    columns: [{ name: "One" }, ...CROSS.map((name, index) => ({ name, numeric: true, fullOnly: index > 4 }))],
    about: "What one unit of the currency on the left buys. Worked out from the European Central Bank’s daily rates.",
    credit: { text: "European Central Bank, through Frankfurter", url: "https://frankfurter.dev/v1/" },
    useData: source(live("cross-rates", 60, async (signal) => data.parseCross(await one("fx-rates", signal), CROSS)), (rows) => ({ rows, problems: [], empty: "No rates have been published in the last five weeks." })),
  },
  {
    code: "GLCO", title: "Commodities, monthly", group: "markets",
    columns: [{ name: "Commodity", wide: true }, { name: "Unit", fullOnly: true }, { name: "Price", numeric: true }, { name: "1 month", numeric: true }, { name: "1 year", numeric: true }],
    about: "Average for the last full month. Oil, gas, coal, metals and food have no free live price that allows this use.",
    credit: { text: "International Monetary Fund, Primary Commodity Prices", url: "https://www.imf.org/en/Research/commodity-prices" },
    useData: source(live("commodities", 12 * 60, async (signal) => parseCommodities(await one("commodities", signal))), ({ rows, missing }) => ({ rows, problems: missing.length > 0 ? [`Missing: ${missing.join(", ")}.`] : [], empty: "" })),
  },
  {
    code: "ECO", title: "Economic calendar", group: "markets", columns: [{ name: "UTC" }, { name: "Release", wide: true }, { name: "By", fullOnly: true }],
    about: "The next 45 days: US interest-rate meetings, main Federal Reserve and Bureau of Economic Analysis releases, and Eurostat’s main indicators. No forecasts: those are not free. US jobs and inflation dates are missing, and the Federal Reserve lists its meetings only weeks ahead.",
    credit: { text: "Federal Reserve, BEA, Eurostat", url: "https://www.federalreserve.gov/newsevents/calendar.htm" },
    useData: source(live("calendar", 6 * 60, loadCalendar), ({ rows, problems }) => ({ rows, problems, empty: "Nothing is listed for the next 45 days." })),
  },
  {
    code: "ECST", title: "Economies", group: "markets",
    columns: [{ name: "Country", wide: true }, { name: "GDP", numeric: true }, { name: "Growth", numeric: true }, { name: "Inflation", numeric: true }, { name: "Unemployment", numeric: true, fullOnly: true }],
    about: "The newest yearly figure of each kind, with its year. Largest economies first.",
    credit: { text: "World Bank, World Development Indicators, CC BY 4.0", url: "https://data.worldbank.org/" },
    useData: source(live("economies", 24 * 60, async (signal) => parseEconomies(await one("economies", signal))), ({ rows, skipped }) => ({ rows, problems: skippedNote(skipped), empty: "The World Bank returned no figures." })),
  },
  quotes("EQ", "Shares", "stocks", "Tokens on Kraken that follow company shares. They are not the shares, and trade when exchanges are closed."),
  {
    code: "TOP", title: "News headlines", group: "world", columns: [{ name: "UTC" }, { name: "Headline", wide: true }, { name: "Outlet" }],
    about: "English headlines from the newest quarter-hour that match a list of security and disaster words.",
    credit: { text: "GDELT Project", url: "https://www.gdeltproject.org/" },
    useData: source(live("news", 10, loadHeadlines), ({ items, problems }) => ({ problems, empty: "No headline in the newest quarter-hour matched.", rows: [...items].sort(newest).map((item) => data.itemRow(item, [clock(item.time), item.title, value(item, "Published by")])) })),
  },
  {
    code: "ALRT", title: "Serious events", group: "world", columns: [{ name: "UTC" }, { name: "Event", wide: true }, { name: "Source" }],
    about: "Orange and red disaster alerts, earthquakes from magnitude 4.5, new volcanic activity and extreme US weather, newest first.",
    credit: { text: "GDACS, USGS, Smithsonian, NWS", url: "https://www.gdacs.org/" },
    useData: source(live("alerts", 3, loadAlerts), ({ items, problems }) => ({ problems, empty: "None of the sources has a serious event now.", rows: [...items].sort(newest).map((item) => data.itemRow(item, [clock(item.time), item.title, item.sourceName], item.id.split(" ")[0])) })),
  },
  {
    code: "KEV", title: "Exploited vulnerabilities", group: "world", columns: [{ name: "Added" }, { name: "CVE" }, { name: "Product", wide: true }],
    about: "Vulnerabilities that attackers are known to use. The newest 200.",
    credit: { text: "CISA", url: "https://www.cisa.gov/known-exploited-vulnerabilities-catalog" },
    useData: source(exploitedQuery, ({ rows, skipped }) => ({ rows: rows.slice(0, 200), problems: skippedNote(skipped), empty: "The catalog is empty." })),
  },
  {
    code: "NETS", title: "Internet disruption", group: "world", columns: [{ name: "Since, UTC" }, { name: "Country", wide: true }, { name: "Signal" }],
    about: "Countries where a measured signal is below normal now. A small drop is often routine.",
    credit: { text: "IODA, Georgia Institute of Technology", url: "https://ioda.inetintel.cc.gatech.edu/" },
    useData: source(live("internet", 10, (signal) => loadInternet("7d", signal)), ({ items, problems }) => ({ problems, empty: "No country has a signal below normal in the last 3 days’ alerts.", rows: [...items].sort((a, b) => b.weight - a.weight || newest(a, b)).map((item) => data.itemRow(item, [clock(item.time), item.title, value(item, "Signal")], "internet")) })),
  },
  {
    code: "WX", title: "US weather warnings", group: "world", columns: [{ name: "Issued, UTC" }, { name: "Warning", wide: true }, { name: "Severity" }],
    about: "Severe and extreme warnings in force in the United States.",
    credit: { text: "US National Weather Service", url: "https://www.weather.gov/" },
    useData: source(live("weather", 5, async (signal) => finish([parse.parseWeather(await one("weather-us", signal))])), ({ items, problems }) => ({ problems, empty: "No severe or extreme warning is in force.", rows: [...items].sort((a, b) => b.weight - a.weight || newest(a, b)).map((item) => data.itemRow(item, [clock(item.time), item.title, value(item, "Severity")], "weather")) })),
  },
  {
    code: "DON", title: "Disease outbreaks", group: "world", columns: [{ name: "Published" }, { name: "Outbreak", wide: true }],
    about: "World Health Organization outbreak notices, newest 30.",
    credit: { text: "World Health Organization", url: "https://www.who.int/emergencies/disease-outbreak-news" },
    useData: source(outbreaksQuery, ({ rows, skipped }) => ({ rows, problems: skippedNote(skipped), empty: "No outbreak notices were returned." })),
  },
  {
    code: "SPWX", title: "Space weather", group: "world", columns: [{ name: "Scale, 0 to 5", wide: true }, { name: "Now" }, { name: "Tomorrow" }],
    about: "Storms on the sun can disturb radio, satellites and power grids. A Kp of 5 or more is a geomagnetic storm.",
    credit: { text: "NOAA Space Weather Prediction Center", url: "https://www.swpc.noaa.gov/" },
    useData: source(live("space", 5, async (signal) => {
      const [scales, kp] = await Promise.all([one("space-scales", signal), one("space-kp", signal)]);
      return { rows: data.parseSpaceScales(scales), points: data.parseKp(kp) };
    }), ({ rows, points }) => ({ rows, problems: [], empty: "", chart: <Chart points={points} kind="bars" height={70} min={0} max={9} name="Kp index, every 3 hours" format={(number) => number.toFixed(1)} /> })),
  },
  {
    code: "LNCH", title: "Rocket launches", group: "world", columns: [{ name: "Planned, UTC" }, { name: "Mission", wide: true }, { name: "Status" }],
    about: "The next 25 launches. Dates often move.",
    credit: { text: "The Space Devs, Launch Library 2", url: "https://thespacedevs.com/llapi" },
    useData: source(live("launches", 60, async (signal) => finish([parse.parseLaunches(await one("launches", signal))])), ({ items, problems }) => ({ problems, empty: "No launches are planned.", rows: items.map((item) => data.itemRow(item, [value(item, "Planned for").slice(5, 16), item.title, value(item, "Status")], "launches")) })),
  },
];

const candles = (feed: "candles" | "candles-daily", minutes: number) => (pair: string) => queryOptions({
  queryKey: [feed, pair],
  queryFn: async ({ signal }) => data.parseCandles(await readFeed(await apiFeed(`/api/map/${feed}?pair=${encodeURIComponent(pair)}`, signal)), pair),
  staleTime: minutes * 60_000, refetchInterval: minutes * 60_000, retry: false,
});
export const hourlyQuery = candles("candles", 5);
/** Up to two years. */
export const dailyQuery = candles("candles-daily", 60);

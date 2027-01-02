import { queryOptions, useMutation, useQuery } from "@tanstack/react-query";
import type { Alerts } from "../../shared/alerts";
import { findInstrument } from "../../shared/markets";
import { lookSchema, type CaughtUp, type Look, type Seen } from "../../shared/today";
import type { Watchlist } from "../../shared/watchlist";
import { alertsQuery } from "../alerts/data";
import { ApiError, apiAsk, apiGet, wikipediaVersions } from "../lib/api";
import { queryClient } from "../lib/queries";
import type { Link } from "../lib/saved";
import { readFeed } from "../map/read";
import { parseWars, townChanges, type TownChange, type WarState } from "../map/wars";
import type { Quote } from "../monitor/data";
import { watchlistQuery } from "../watchlist/data";

const HERE = "darshan-look";
/** A guest's last look stays in their browser. */
function readHere(): Look {
  try {
    return lookSchema.parse(JSON.parse(localStorage.getItem(HERE) ?? '{"look":null}')).look;
  } catch {
    return null;
  }
}
const lookQuery = (owner: boolean) => queryOptions({
  queryKey: ["today", owner],
  queryFn: async ({ signal }): Promise<Look> => (owner ? (await apiGet("/api/today", lookSchema, signal)).look : readHere()),
  staleTime: 60_000,
  // Another device may have caught up in the meantime.
  refetchOnWindowFocus: true,
});

export function useLook(owner: boolean) {
  const query = useQuery(lookQuery(owner));
  const save = useMutation({
    /** `first` marks the start, which the analyst did not ask for. */
    mutationFn: async (asked: { now: CaughtUp; first: boolean }): Promise<Look> => {
      if (owner) return (await apiAsk("/api/today", asked.now, lookSchema)).look;
      const look = { at: new Date().toISOString(), seen: asked.now.seen };
      try {
        localStorage.setItem(HERE, JSON.stringify({ look }));
      } catch {
        // Storage can be blocked. It then lasts until the page is closed.
      }
      return look;
    },
    onSuccess: async (look) => {
      await queryClient.cancelQueries({ queryKey: ["today"] });
      queryClient.setQueryData(lookQuery(owner).queryKey, look);
      if (owner) await Promise.all([alertsQuery, watchlistQuery].map(({ queryKey }) => queryClient.invalidateQueries({ queryKey })));
    },
  });
  return { query, save };
}

/** What to remember. A part that failed to load keeps what was seen before, so its changes are not lost. */
export function seenNow(before: Seen | undefined, quotes: readonly Quote[] | undefined, wars: readonly WarState[] | undefined, at: string): Seen {
  const prices = quotes && quotes.length > 0 ? { at, values: { ...before?.prices?.values, ...Object.fromEntries(quotes.map(({ instrument, last }) => [instrument.symbol, last])) } } : before?.prices;
  const maps = wars && wars.length > 0 ? { at, values: { ...before?.wars?.values, ...Object.assign({}, ...wars.map(({ revisions }) => revisions)) as Record<string, number> } } : before?.wars;
  return { ...(prices ? { prices } : {}), ...(maps ? { wars: maps } : {}) };
}
const newest = (times: string[]) => times.sort().at(-1) ?? null;
export const shownUpTo = (alerts: Alerts | undefined, list: Watchlist | undefined) => ({
  alertsUpTo: newest((alerts?.hits ?? []).map(({ retrievedAt }) => retrievedAt)),
  changesUpTo: newest((list?.changes ?? []).map(({ detectedAt }) => detectedAt)),
});

/** What the analyst follows: the prices and countries on their watchlist, and the prices they have alerts for. */
export function followed(links: readonly Link[], alerts: Alerts | undefined): { symbols: string[]; countries: string[] } {
  const symbols = [
    ...links.flatMap(({ to }) => /^\/(?:chart\/|compare#)([\w,]+)$/.exec(to)?.[1]?.split(",") ?? []),
    ...(alerts?.rules ?? []).filter(({ kind }) => kind === "price").map(({ subject }) => subject),
  ].flatMap((symbol) => findInstrument(symbol)?.symbol ?? []);
  return { symbols: [...new Set(symbols)], countries: [...new Set(links.flatMap(({ to }) => /^\/country\/([A-Z]{2})$/.exec(to)?.[1] ?? []))] };
}

/** A price that is not followed is mentioned from this many percent on. */
export const BIG_MOVE = 5;
/** Less than this, and even a followed price has not moved. */
export const SMALL_MOVE = 0.1;
export interface Move {
  quote: Quote;
  before: number;
  percent: number;
  followed: boolean;
}
/** Followed prices first, then the largest of the others. */
export function moves(quotes: readonly Quote[], before: Record<string, number>, symbols: readonly string[]): Move[] {
  const all = quotes.flatMap((quote): Move[] => {
    const was = before[quote.instrument.symbol];
    return was === undefined ? [] : [{ quote, before: was, percent: (quote.last / was - 1) * 100, followed: symbols.includes(quote.instrument.symbol) }];
  }).sort((a, b) => Math.abs(b.percent) - Math.abs(a.percent));
  return [...all.filter((move) => move.followed && Math.abs(move.percent) >= SMALL_MOVE), ...all.filter((move) => !move.followed && Math.abs(move.percent) >= BIG_MOVE).slice(0, 5)];
}

export interface WarNews {
  war: WarState;
  changes: TownChange[];
  /** Wikipedia's own page that shows what was edited. */
  edits: string;
}
/** Wars whose map was edited since, with the towns that changed hands on it. */
export const warNewsQuery = (wars: readonly WarState[], before: Record<string, number>) => {
  const edited = wars.flatMap((war) => {
    const pages = Object.entries(war.revisions);
    const page = pages.find(([title, revision]) => before[title] !== undefined && before[title] !== revision);
    return page && pages.every(([title]) => before[title] !== undefined) ? [{ war, was: before[page[0]] ?? 0, is: page[1] }] : [];
  });
  const ids = [...new Set(edited.flatMap(({ war }) => Object.keys(war.revisions).map((title) => before[title] ?? 0)))];
  return queryOptions({
    queryKey: ["war-news", ids, edited.map(({ is }) => is)],
    queryFn: async ({ signal }): Promise<{ news: WarNews[]; missing: string[] }> => {
      if (ids.length === 0) return { news: [], missing: [] };
      const old = parseWars(await readFeed(await wikipediaVersions(ids, signal)));
      const news: WarNews[] = [];
      const missing: string[] = [];
      for (const { war, was, is } of edited) {
        const then = old.wars.find((candidate) => candidate.war.id === war.war.id);
        if (then) news.push({ war, changes: townChanges(then, war), edits: `https://en.wikipedia.org/w/index.php?diff=${is}&oldid=${was}` });
        else missing.push(war.war.name);
      }
      return { news: news.filter(({ changes }) => changes.length > 0).sort((a, b) => b.changes.length - a.changes.length), missing };
    },
    staleTime: Infinity,
    retry: false,
  });
};

export const why = (error: unknown) => (error instanceof ApiError ? error.message : "It could not be read.");

import { useSyncExternalStore } from "react";
import { z } from "zod";
import { isTrendCountry, recentDays, TREND_COUNTRIES, type TrendCountry } from "../../shared/trends";
import { apiFeed, wikipediaDescriptions } from "../lib/api";
import { file } from "../map/layers";
import { unescape, webLink, xmlBlocks, xmlText } from "../map/parse";
import { checkRows, parseJson, readFeed, unreadable, type FeedFile } from "../map/read";
import { findThings } from "./hype";
import type { Row } from "../monitor/data";
import { live } from "../monitor/live";

// Trends name people. A name is shown as a topic only: no account names, authors or pictures are read here,
// and nothing on these lists is stored.
export interface Trends {
  rows: Row[];
  /** Entries that are not in the panel, but still say what is popular. */
  others?: Row[];
  skipped: number;
}
const from = ({ sourceUrl, retrievedAt }: FeedFile) => ({ sourceUrl, retrievedAt });
const count = (value: number) => value.toLocaleString("en-US");
/** Enough of a description to know what something is. */
const short = (text = "") => { const plain = text.replace(/\s+/g, " ").trim(); return plain.length > 180 ? `${plain.slice(0, 180).replace(/\s+\S*$/, "")}…` : plain || undefined; };
const whole = z.int().nonnegative();

export function parseSearches(feed: FeedFile): Trends {
  if (!feed.text.includes("<rss")) throw unreadable();
  const items = xmlBlocks(feed.text, "item");
  const rows = items.flatMap((item): Row[] => {
    // The first title is the search. Later ones belong to news stories.
    const [title, traffic] = [xmlText(item, "title"), xmlText(item, "ht:approx_traffic")];
    if (!title || !traffic) return [];
    const news = xmlBlocks(item, "ht:news_item").flatMap((story) => {
      const headline = xmlText(story, "ht:news_item_title");
      return headline ? [{ headline, outlet: xmlText(story, "ht:news_item_source") ?? "", url: xmlText(story, "ht:news_item_url") }] : [];
    });
    return [{
      id: title, title, cells: [traffic, title], link: webLink(news[0]?.url), why: news[0] ? (news[0].outlet ? `${news[0].headline} (${news[0].outlet})` : news[0].headline) : undefined, ...from(feed),
      facts: [["Searches, about", traffic], ["Started", xmlText(item, "pubDate") ?? "Not given"], ...news.map(({ headline, outlet }): [string, string] => ["In the news", outlet ? `${headline} (${outlet})` : headline])],
      raw: { title, approx_traffic: traffic, pubDate: xmlText(item, "pubDate"), news },
    }];
  });
  if (items.length > 0 && rows.length === 0) throw unreadable();
  const size = (row: Row) => Number(row.facts[0]?.[1].replace(/\D/g, ""));
  return { rows: rows.sort((a, b) => size(b) - size(a)), skipped: items.length - rows.length };
}

const topSchema = z.object({ items: z.array(z.object({ year: z.string(), month: z.string(), day: z.string(), articles: z.array(z.unknown()) })).min(1) });
const articleSchema = z.object({ article: z.string().min(1), views: whole, rank: whole });
/** Pages that are always on the list, such as the main page, and lists of the dead. */
const NOT_ARTICLES = /^(?:Main_Page$|\.|Deaths_in_|(?:Special|Wikipedia|Portal|File|Help|Category|Template|Talk|User|Draft|Module):)/;
export function topDay(feed: FeedFile): string {
  const [list] = parseJson(feed.text, topSchema).items;
  return list ? `${list.year}-${list.month}-${list.day}` : "";
}
/** The articles that gained the most readers since the day before. */
export function parseReading(newest: FeedFile, before: FeedFile): Trends {
  const read = (feed: FeedFile) => checkRows(parseJson(feed.text, topSchema).items[0]?.articles ?? [], articleSchema);
  const [now, then] = [read(newest), read(before)];
  const earlier = new Map(then.rows.map(({ article, views }) => [article, views]));
  // An article missing from the earlier list had at most as many readers as the last one on it.
  const least = Math.min(...then.rows.map(({ views }) => views));
  const all = now.rows
    .filter(({ article }) => !NOT_ARTICLES.test(article))
    .map((entry) => ({ ...entry, was: earlier.get(entry.article), gain: entry.views - (earlier.get(entry.article) ?? least) }))
    .sort((a, b) => b.gain - a.gain)
    .map(({ gain, was, ...entry }) => {
      const title = entry.article.replaceAll("_", " ");
      const row: Row = {
        id: entry.article, title, cells: [`+${count(gain)}`, title, count(entry.views)], link: `https://en.wikipedia.org/wiki/${encodeURIComponent(entry.article)}`,
        facts: [["Views", `${count(entry.views)} on ${topDay(newest)}`], ["The day before", was === undefined ? `Not among the 1,000 most read, so fewer than about ${count(least)}` : count(was)]],
        ...from(newest), raw: { ...entry, views_the_day_before: was ?? null },
      };
      return { row, gain, rank: entry.rank };
    });
  const rising = all.filter(({ gain }) => gain > 0).slice(0, 40);
  const mostRead = all.filter((entry) => !rising.includes(entry)).sort((a, b) => a.rank - b.rank).slice(0, 150);
  return { rows: rising.map(({ row }) => row), others: mostRead.map(({ row }) => row), skipped: now.skipped };
}

const topicsSchema = z.object({ topics: z.array(z.unknown()) });
const topicSchema = z.object({ displayName: z.string().min(1), description: z.string().optional(), link: z.string().regex(/^\/(?!\/)/) });
export function parseBluesky(feed: FeedFile): Trends {
  const { rows, skipped } = checkRows(parseJson(feed.text, topicsSchema).topics, topicSchema);
  return {
    skipped,
    rows: rows.map(({ displayName, description, link }) => ({
      id: `bluesky ${displayName}`, title: displayName, cells: ["Bluesky", displayName], link: `https://bsky.app${link}`, why: short(description),
      facts: [["What it is about", description?.trim() ? description : "Not given"]], ...from(feed), raw: { displayName, description },
    })),
  };
}

const uses = z.array(z.object({ day: z.string(), accounts: z.coerce.number().int(), uses: z.coerce.number().int() }));
const tagSchema = z.object({ name: z.string().min(1), url: z.string(), history: uses });
const linkSchema = z.object({ title: z.string().min(1), url: z.string(), description: z.string(), provider_name: z.string(), language: z.string().nullish(), history: uses });
/** Today has only just begun in the morning, so yesterday counts too. */
const accounts = (history: z.infer<typeof uses>) => history.slice(0, 2).reduce((sum, day) => sum + day.accounts, 0);
const ACCOUNTS = "Accounts, today and yesterday";
export function parseTags(feed: FeedFile): Trends {
  const { rows, skipped } = checkRows(parseJson(feed.text, z.array(z.unknown())), tagSchema);
  return {
    skipped,
    rows: rows.map(({ name, url, history }) => ({
      id: `mastodon ${name}`, title: `#${name}`, cells: ["Mastodon", `#${name}`], link: webLink(url),
      facts: [[ACCOUNTS, count(accounts(history))]], ...from(feed), raw: { name, url, history },
    })),
  };
}
export function parseLinks(feed: FeedFile): Trends {
  const { rows, skipped } = checkRows(parseJson(feed.text, z.array(z.unknown())), linkSchema);
  return {
    skipped,
    rows: rows.map(({ title, url, description, provider_name, language, history }) => ({
      id: url, title, cells: [count(accounts(history)), title, provider_name], link: webLink(url), why: short(description),
      facts: [["Published by", provider_name || "Not given"], [ACCOUNTS, count(accounts(history))], ...(description ? [["Summary", description] as [string, string]] : [])],
      ...from(feed), raw: { title, url, description, provider_name, language, history },
    })),
  };
}

const storySchema = z.object({ objectID: z.string().regex(/^\d+$/), title: z.string().min(1), url: z.string().nullish(), points: whole, num_comments: whole.nullish(), created_at: z.string() });
export function parseStories(feed: FeedFile): Trends {
  const { rows, skipped } = checkRows(parseJson(feed.text, z.object({ hits: z.array(z.unknown()) })).hits, storySchema);
  return {
    skipped,
    rows: rows.sort((a, b) => b.points - a.points).map((story) => {
      const discussion = `https://news.ycombinator.com/item?id=${story.objectID}`;
      return {
        id: story.objectID, title: story.title, cells: [count(story.points), story.title], link: webLink(story.url) ?? discussion,
        facts: [["Points", count(story.points)], ["Comments", count(story.num_comments ?? 0)], ["Posted", story.created_at], ["Discussion", discussion]], ...from(feed), raw: story,
      };
    }),
  };
}

const memeSchema = z.object({ id: z.string().regex(/^\d+$/), name: z.string().min(1), captions: whole });
export function parseMemes(feed: FeedFile): Trends {
  const { rows, skipped } = checkRows(parseJson(feed.text, z.object({ success: z.literal(true), data: z.object({ memes: z.array(z.unknown()) }) })).data.memes, memeSchema);
  return {
    skipped,
    rows: rows.map((meme, index) => ({
      id: meme.id, title: meme.name, cells: [String(index + 1), meme.name, count(meme.captions)], link: `https://imgflip.com/meme/${meme.id}`,
      facts: [["Place in the last 30 days", String(index + 1)], ["Made on Imgflip, all time", count(meme.captions)]], ...from(feed), raw: meme,
    })),
  };
}

const videoSchema = z.object({ id: z.object({ videoId: z.string().regex(/^[\w-]{6,20}$/) }), snippet: z.object({ title: z.string().min(1), publishedAt: z.string() }) });
/** Short videos, most viewed first. Whose they are is left out. */
export function parseVideos(feed: FeedFile): Trends {
  const { rows, skipped } = checkRows(parseJson(feed.text, z.object({ items: z.array(z.unknown()) })).items, videoSchema);
  return {
    skipped,
    rows: rows.map(({ id: { videoId }, snippet }, index) => {
      const title = unescape(snippet.title);
      return {
        id: videoId, title, cells: [String(index + 1), title], link: `https://www.youtube.com/watch?v=${videoId}`,
        facts: [["Posted", snippet.publishedAt]], ...from(feed), raw: { videoId, title: snippet.title, publishedAt: snippet.publishedAt },
      };
    }),
  };
}

const aboutSchema = z.object({ query: z.object({
  redirects: z.array(z.object({ from: z.string(), to: z.string() })).default([]),
  pages: z.array(z.object({ title: z.string(), pageprops: z.object({ "wikibase-shortdesc": z.string().optional() }).optional() })),
}) });
/** What articles are about, by the title that was asked for. */
export async function loadAbout(titles: readonly string[], signal: AbortSignal): Promise<ReadonlyMap<string, string>> {
  // People stay a plain topic: Darshan does not describe them.
  const asked = await findThings(titles, signal);
  if (asked.length === 0) return new Map();
  const { pages, redirects } = parseJson(await (await wikipediaDescriptions(asked, signal)).text(), aboutSchema).query;
  const texts = new Map(pages.map(({ title, pageprops }) => [title, short(pageprops?.["wikibase-shortdesc"])]));
  return new Map(asked.flatMap((title) => {
    const text = texts.get(redirects.find(({ from: old }) => old === title)?.to ?? title);
    return text ? [[title, text] as const] : [];
  }));
}

const coinSchema = z.object({ item: z.object({ id: z.string().regex(/^[\w.-]+$/), name: z.string().min(1), symbol: z.string(), market_cap_rank: whole.nullish(), data: z.object({ price_change_percentage_24h: z.object({ usd: z.number().nullish() }).nullish() }).nullish() }) });
export function parseCoins(feed: FeedFile): Trends {
  const { rows, skipped } = checkRows(parseJson(feed.text, z.object({ coins: z.array(z.unknown()) })).coins, coinSchema);
  return {
    skipped,
    rows: rows.map(({ item }) => {
      const change = item.data?.price_change_percentage_24h?.usd;
      const size = item.market_cap_rank ? `#${item.market_cap_rank}` : "Not ranked";
      return {
        id: item.id, title: item.name, link: `https://www.coingecko.com/en/coins/${item.id}`,
        cells: [item.symbol.toUpperCase(), item.name, typeof change === "number" ? { text: `${change > 0 ? "+" : ""}${change.toFixed(1)}%`, direction: change > 0 ? "up" as const : change < 0 ? "down" as const : "flat" as const } : "Not given"],
        facts: [["Size among all coins", size]], ...from(feed), raw: item,
      };
    }),
  };
}

/** Which country's searches to show. Kept in this browser. */
const KEY = "darshan-trend-country";
const listeners = new Set<() => void>();
let chosen: TrendCountry | undefined;
function readCountry(): TrendCountry {
  if (chosen) return chosen;
  let saved = "";
  try {
    saved = localStorage.getItem(KEY) ?? navigator.language.split("-").at(-1)?.toUpperCase() ?? "";
  } catch {
    // Storage can be blocked. The choice then lasts until the page is closed.
  }
  chosen = isTrendCountry(saved) ? saved : "US";
  return chosen;
}
export function chooseCountry(country: string): void {
  if (!isTrendCountry(country)) return;
  chosen = country;
  try {
    localStorage.setItem(KEY, country);
  } catch {
    // As above.
  }
  listeners.forEach((notify) => { notify(); });
}
export const useCountry = () => useSyncExternalStore((notify) => { listeners.add(notify); return () => { listeners.delete(notify); }; }, readCountry);
export const countryName = (country: TrendCountry) => TREND_COUNTRIES[country];

export const searchesQuery = (country: TrendCountry) => live(`searches ${country}`, 15, async (signal) => parseSearches(await readFeed(await apiFeed(`/api/map/searches?country=${country}`, signal))));
export const readingQuery = live("reading", 60, async (signal) => {
  const newest = await file("wiki-top", signal);
  const [before = ""] = recentDays(Date.parse(topDay(newest)), 1, 1);
  return parseReading(newest, await readFeed(await apiFeed(`/api/map/wiki-top?day=${before}`, signal)));
});
export const blueskyQuery = live("bluesky", 10, async (signal) => parseBluesky(await file("bluesky-topics", signal)));
export const tagsQuery = live("mastodon-tags", 10, async (signal) => parseTags(await file("mastodon-tags", signal)));
export const linksQuery = live("mastodon-links", 10, async (signal) => parseLinks(await file("mastodon-links", signal)));
export const storiesQuery = live("hacker-news", 5, async (signal) => parseStories(await file("hacker-news", signal)));
export const memesQuery = live("memes", 6 * 60, async (signal) => parseMemes(await file("meme-templates", signal)));
export const videosQuery = (country: TrendCountry) => live(`videos ${country}`, 180, async (signal) => parseVideos(await readFeed(await apiFeed(`/api/map/youtube-short?country=${country}`, signal))));
export const coinsQuery = live("coins", 15, async (signal) => parseCoins(await file("coin-searches", signal)));

import { useQuery } from "@tanstack/react-query";
import { finish } from "../map/layers";
import { source } from "../monitor/live";
import type { Panel, PanelView } from "../monitor/panels";
import { blueskyQuery, coinsQuery, countryName, linksQuery, memesQuery, readingQuery, searchesQuery, storiesQuery, tagsQuery, useCountry, type Trends } from "./data";

const view = (empty: string) => ({ rows, skipped }: Trends): PanelView => ({ rows, problems: finish([{ items: [], skipped }]).problems, empty });

/** Two sources in one table. One that fails is named, and the other still shows. */
function useTopics() {
  const [bluesky, mastodon] = [useQuery(blueskyQuery), useQuery(tagsQuery)];
  const both = [{ name: "Bluesky", query: bluesky }, { name: "Mastodon", query: mastodon }];
  const loaded = both.flatMap(({ query }) => query.data ?? []);
  const failed = both.filter(({ query }) => query.error);
  return {
    view: loaded.length > 0 ? {
      rows: loaded.flatMap(({ rows }) => rows), empty: "Neither lists a trending topic now.",
      problems: [...(failed.length === 1 && loaded.length === 1 ? [`Missing: ${failed.map(({ name }) => name).join("")}.`] : []), ...finish(loaded.map(({ skipped }) => ({ items: [], skipped }))).problems],
    } : undefined,
    error: failed.length === 2 || (failed.length > 0 && loaded.length === 2) ? failed[0]?.query.error ?? null : null,
    isFetching: bluesky.isFetching || mastodon.isFetching,
    updatedAt: Math.max(bluesky.dataUpdatedAt, mastodon.dataUpdatedAt),
    retry: () => { void bluesky.refetch(); void mastodon.refetch(); },
  };
}

function useSearches() {
  const country = useCountry();
  const query = useQuery(searchesQuery(country));
  const shown = query.data && view(`Google lists no trending search for ${countryName(country)} now.`)(query.data);
  return {
    view: shown && { ...shown, chart: <p className="text-sm">{countryName(country)}</p> },
    error: query.error, isFetching: query.isFetching, updatedAt: query.dataUpdatedAt, retry: () => void query.refetch(),
  };
}

export const BUZZ_PANELS: readonly Panel[] = [
  {
    code: "SRCH", title: "Trending searches", group: "buzz", columns: [{ name: "Searches" }, { name: "Search", wide: true }],
    about: "What people in one country have suddenly begun to search for. Choose the country on the Buzz page. Data source:",
    credit: { text: "Google Trends", url: "https://www.google.com/trends" }, useData: useSearches,
  },
  {
    code: "READ", title: "Rising on Wikipedia", group: "buzz", columns: [{ name: "More views" }, { name: "Article", wide: true }, { name: "Views", numeric: true, fullOnly: true }],
    about: "English articles that gained the most readers in a day. Published once a day. Software can add to the counts.",
    credit: { text: "Wikimedia Foundation, CC0", url: "https://doc.wikimedia.org/generated-data-platform/aqs/analytics-api/" }, useData: source(readingQuery, view("No article gained readers.")),
  },
  {
    code: "TALK", title: "Trending topics", group: "buzz", columns: [{ name: "On" }, { name: "Topic", wide: true }],
    about: "Each network’s own list. Mastodon’s is from its largest server, mastodon.social. Both have far fewer users than X or TikTok.",
    credit: { text: "Bluesky and mastodon.social", url: "https://docs.joinmastodon.org/methods/trends/" }, useData: useTopics,
  },
  {
    code: "SHAR", title: "Most shared links", group: "buzz", columns: [{ name: "Accounts" }, { name: "Page", wide: true }, { name: "Site" }],
    about: "Pages that many accounts on mastodon.social are sharing, today and yesterday.",
    credit: { text: "mastodon.social", url: "https://docs.joinmastodon.org/methods/trends/" }, useData: source(linksQuery, view("No link is trending now.")),
  },
  {
    code: "MEME", title: "Popular memes", group: "buzz", columns: [{ name: "Place" }, { name: "Meme", wide: true }, { name: "Made", numeric: true }],
    about: "The formats people made most memes with in the last 30 days, on one site. “Made” counts all time. New jokes are slow to show here.",
    credit: { text: "Imgflip", url: "https://imgflip.com/" }, useData: source(memesQuery, view("Imgflip lists no memes.")),
  },
  {
    code: "TECH", title: "Hacker News front page", group: "buzz", columns: [{ name: "Points" }, { name: "Story", wide: true }],
    about: "What programmers and founders are voting up.",
    credit: { text: "Hacker News, through Algolia", url: "https://hn.algolia.com/api" }, useData: source(storiesQuery, view("The front page is empty.")),
  },
  {
    code: "COINS", title: "Most searched coins", group: "buzz", columns: [{ name: "Coin" }, { name: "Name", wide: true }, { name: "24 hours", numeric: true }],
    about: "Coins looked up most on CoinGecko in the last day. Attention is easy to fake, and is not a reason to buy.",
    credit: { text: "Powered by CoinGecko", url: "https://www.coingecko.com/" }, useData: source(coinsQuery, view("No coins are listed.")),
  },
];

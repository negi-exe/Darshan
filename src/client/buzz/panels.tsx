import { useQuery } from "@tanstack/react-query";
import { finish } from "../map/layers";
import { source } from "../monitor/live";
import type { Panel, PanelState, PanelView } from "../monitor/panels";
import { blueskyQuery, coinsQuery, countryName, linksQuery, loadAbout, memesQuery, readingQuery, searchesQuery, storiesQuery, tagsQuery, useCountry, videosQuery, type Trends } from "./data";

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

function useSearches(): PanelState {
  const country = useCountry();
  const query = useQuery(searchesQuery(country));
  const shown = query.data && view(`Google lists no trending search for ${countryName(country)} now.`)(query.data);
  return {
    view: shown && { ...shown, subject: countryName(country), chart: <p className="text-sm">{countryName(country)}</p> },
    error: query.error, isFetching: query.isFetching, updatedAt: query.dataUpdatedAt, retry: () => void query.refetch(),
  };
}

/** The rising articles, each with Wikipedia’s few words about it. */
function useReading(): PanelState {
  const query = useQuery(readingQuery);
  const titles = (query.data?.rows ?? []).slice(0, 40).map(({ title }) => title);
  const about = useQuery({ queryKey: ["articles", titles], queryFn: ({ signal }) => loadAbout(titles, signal), enabled: titles.length > 0, staleTime: 6 * 3_600_000, retry: false });
  const shown = query.data && view("No article gained readers.")(query.data);
  return {
    view: shown && {
      ...shown, rows: shown.rows.map((row) => { const why = about.data?.get(row.title); return why ? { ...row, why, facts: [...row.facts, ["Wikipedia says", why]] } : row; }),
      problems: [...shown.problems, ...(about.error ? [`What the articles are about could not be loaded. ${about.error.message}`] : [])],
    },
    error: query.error, isFetching: query.isFetching, updatedAt: query.dataUpdatedAt, retry: () => void query.refetch(),
  };
}

function useVideos(): PanelState {
  const country = useCountry();
  const query = useQuery(videosQuery(country));
  const shown = query.data && view("YouTube returned no short videos.")(query.data);
  return {
    view: shown && { ...shown, subject: countryName(country), chart: (
      <p className="text-sm">
        {countryName(country)}. <span className="text-xs text-muted">From YouTube, under its <a href="https://www.youtube.com/t/terms" target="_blank" rel="noopener noreferrer" className="inline-block min-h-6 underline">terms</a> and <a href="https://policies.google.com/privacy" target="_blank" rel="noopener noreferrer" className="inline-block min-h-6 underline">Google’s privacy policy</a>.</span>
      </p>
    ) },
    error: query.error, isFetching: query.isFetching, updatedAt: query.dataUpdatedAt, retry: () => void query.refetch(),
  };
}

/** Only for an owner who has added a YouTube key. */
export const VIDEOS: Panel = {
  code: "TUBE", title: "Short videos on YouTube", group: "buzz", noAi: true, columns: [{ name: "Place" }, { name: "Video", wide: true }],
  about: "The most viewed short videos tagged #shorts from the last two days, as YouTube’s search gives them. YouTube publishes no list of popular Shorts, so this is an estimate. Source:",
  credit: { text: "YouTube", url: "https://www.youtube.com/" }, useData: useVideos,
};

export const BUZZ_PANELS: readonly Panel[] = [
  {
    code: "SRCH", title: "Trending searches", group: "buzz", topics: true, columns: [{ name: "Searches" }, { name: "Search", wide: true }],
    about: "What people in one country have suddenly begun to search for. Choose the country on the Buzz page. Data source:",
    credit: { text: "Google Trends", url: "https://www.google.com/trends" }, useData: useSearches,
  },
  {
    code: "READ", title: "Rising on Wikipedia", group: "buzz", columns: [{ name: "More views" }, { name: "Article", wide: true }, { name: "Views", numeric: true, fullOnly: true }],
    about: "English articles that gained the most readers in a day. Published once a day. Software can add to the counts. Each shows what it is about, unless it is about a person.",
    credit: { text: "Wikimedia Foundation, CC0, and Wikipedia, CC BY-SA 4.0", url: "https://doc.wikimedia.org/generated-data-platform/aqs/analytics-api/" }, useData: useReading,
  },
  {
    code: "TALK", title: "Trending topics", group: "buzz", topics: true, columns: [{ name: "On" }, { name: "Topic", wide: true }],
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
    about: "Coins looked up most on CoinGecko in the last day. “24 hours” is the change in price, not in searches. Attention is easy to fake, and is not a reason to buy.",
    credit: { text: "Powered by CoinGecko", url: "https://www.coingecko.com/" }, useData: source(coinsQuery, view("No coins are listed.")),
  },
];

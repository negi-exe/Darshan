import { useQueries, useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { linesOf, useAi, useExplained } from "../ai/explain";
import { PageOverview } from "../ai/overview";
import { TREND_COUNTRIES } from "../../shared/trends";
import { alertLink } from "../alerts/data";
import { StatusLabel } from "../components/status";
import { Time } from "../components/time";
import { useOwner } from "../guests/guests";
import { archiveLink } from "../lib/commands";
import { PanelFrame, Why } from "../monitor/panel-frame";
import { blueskyQuery, chooseCountry, coinsQuery, countryName, linksQuery, memesQuery, readingQuery, searchesQuery, storiesQuery, tagsQuery, useCountry } from "./data";
import { findHype, findThings, type Hype, type PlaceName, type Seen } from "./hype";
import { BUZZ_PANELS, VIDEOS } from "./panels";

export function BuzzPage() {
  const country = useCountry();
  const { youtube } = useAi();
  const panels = youtube ? [...BUZZ_PANELS, VIDEOS] : BUZZ_PANELS;
  return (
    <>
      <title>Buzz | Darshan</title>
      <h1 className="sr-only">Buzz</h1>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-3 pt-2 text-sm">
        <label className="flex items-center gap-2">
          <span className="text-muted">Searches in</span>
          <select value={country} onChange={(event) => { chooseCountry(event.target.value); }} className="min-h-8 border border-control bg-panel px-2">
            {Object.entries(TREND_COUNTRIES).sort(([, a], [, b]) => a.localeCompare(b)).map(([code, name]) => <option key={code} value={code}>{name}</option>)}
          </select>
        </label>
        <p className="text-muted">Popular does not mean true or important.</p>
      </div>
      <div className="grid gap-2 p-2 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
        <PageOverview name="Buzz" panels={BUZZ_PANELS} subject={countryName(country)} className="sm:col-span-2 xl:col-span-3 2xl:col-span-4" />
        <HypeFrame />
        {panels.map((panel) => <PanelFrame key={panel.code} panel={panel} />)}
      </div>
      <p className="px-3 pb-3 text-sm text-muted">
        TikTok offers no free list that other sites may use. <a href="https://ads.tiktok.com/business/creativecenter/inspiration/popular/hashtag/pc/en" target="_blank" rel="noopener noreferrer" className="inline-block min-h-6 text-accent underline">See its own list of popular hashtags</a>
      </p>
    </>
  );
}

const shownOnly = (code: string, subject: string) => ({ key: `topics ${code} ${subject}`, kind: "topics" as const, about: "", entries: undefined });

function HypeFrame() {
  const country = useCountry();
  const owner = useOwner();
  const sources: { place: PlaceName; what: string; query: typeof blueskyQuery }[] = [
    { place: "Google", what: "Google searches", query: searchesQuery(country) },
    { place: "Wikipedia", what: "Wikipedia", query: readingQuery },
    { place: "Bluesky", what: "Bluesky", query: blueskyQuery },
    { place: "Mastodon", what: "Mastodon topics", query: tagsQuery },
    { place: "Mastodon", what: "Mastodon links", query: linksQuery },
    { place: "Hacker News", what: "Hacker News", query: storiesQuery },
    { place: "Imgflip", what: "Imgflip", query: memesQuery },
    { place: "CoinGecko", what: "CoinGecko", query: coinsQuery },
  ];
  const results = useQueries({ queries: sources.map(({ query }) => query) });
  const loading = results.some(({ isPending }) => isPending);
  const missing = sources.filter((_, index) => results[index]?.error && !results[index].data).map(({ what }) => what);
  const seen = sources.flatMap(({ place }, index) => [...(results[index]?.data?.rows ?? []), ...(results[index]?.data?.others ?? [])].map((row): Seen => ({ place, row })));
  const hype = loading ? [] : findHype(seen);
  const topics = hype.map(({ topic }) => topic);
  const things = useQuery({ queryKey: ["things", topics], queryFn: ({ signal }) => findThings(topics, signal), enabled: owner && topics.length > 0, staleTime: 6 * 3_600_000, retry: false });
  // The lines that those panels have had written. It never asks for any.
  const searches = linesOf(useExplained(shownOnly("SRCH", countryName(country)), false).data);
  const talk = linesOf(useExplained(shownOnly("TALK", ""), false).data);
  const lineOf = ({ place, row }: Seen) => (place === "Google" ? searches : place === "Bluesky" ? talk : undefined)?.get(row.id);
  const allFailed = missing.length === sources.length;
  return (
    <section aria-labelledby="hype" className="frame flex h-80 min-w-0 flex-col bg-panel xl:col-span-2 2xl:col-span-1">
      <header className="title-bar px-2 py-1"><h2 id="hype" className="text-sm font-semibold">In several places at once</h2></header>
      <div className="min-h-0 flex-1 overflow-auto" tabIndex={0} role="group" aria-label="In several places at once, data">
        {allFailed ? <p role="status" className="px-2.5 py-1.5 text-sm"><StatusLabel tone="bad">Unavailable</StatusLabel> None of the lists could be loaded.</p>
          : missing.length > 0 ? <p className="px-2.5 py-1 text-sm"><StatusLabel tone="warn">Incomplete</StatusLabel> Missing: {missing.join(", ")}.</p> : null}
        {things.error ? <p className="px-2.5 py-1 text-sm"><StatusLabel tone="warn">Incomplete</StatusLabel> The archive and alert links are off, because topics could not be checked. {things.error.message}</p> : null}
        {loading ? <p role="status" className="px-2.5 py-2 text-sm text-muted">Loading…</p> : null}
        {!loading && !allFailed && hype.length === 0 ? <p className="px-2.5 py-2 text-sm text-muted">No topic is on more than one list now.</p> : null}
        <ul>{hype.map((item) => <HypeItem key={item.topic} item={item} lineOf={lineOf} thing={things.data?.includes(item.topic) ?? false} />)}</ul>
        <p className="border-t border-line px-2.5 py-1.5 text-xs text-muted">
          Topics whose name is on the lists of two places or more. Matched word for word, so some are missed and some are chance.{owner ? " Archive and alert links show only for topics that Wikipedia says are not a person." : ""}
        </p>
      </div>
    </section>
  );
}

function HypeItem({ item: { topic, seen, places }, thing, lineOf }: { item: Hype; thing: boolean; lineOf: (seen: Seen) => string | undefined }) {
  // A row can mention a topic in passing. Its line is used only when it is about this one.
  const isNamed = (text: string | undefined) => text?.toLowerCase().includes(topic.toLowerCase()) ?? false;
  const about = (text: (seen: Seen) => string | undefined) => seen.filter((entry) => isNamed(entry.row.title) || isNamed(text(entry))).map(text).find(Boolean);
  const line = about(lineOf);
  const why = about(({ row }) => row.why);
  const names = [...new Set(seen.map(({ place }) => place))];
  return (
    <li className="border-b border-line px-2.5 py-1 text-[0.8125rem]/5">
      <details>
        <summary className="min-h-6 cursor-pointer hover:bg-accent-soft">
          <span className="font-medium wrap-anywhere">{topic}</span> <span className="text-muted">{places} places: {names.join(", ")}</span>
          {line ?? why ? <Why line={line} why={why} /> : null}
        </summary>
        <ul className="mt-1 space-y-2 border-l-2 border-accent bg-page px-3 py-2">
          {seen.slice(0, 12).map(({ place, row }) => (
            <li key={`${place} ${row.id}`}>
              <p className="wrap-anywhere"><span className="text-muted">{place}: </span>{row.link ? <a href={row.link} target="_blank" rel="noopener noreferrer" className="inline-block min-h-6 text-accent underline">{row.title}</a> : row.title}</p>
              <p className="text-xs text-muted wrap-anywhere">{row.sourceUrl}, <Time iso={row.retrievedAt} /></p>
              <details>
                <summary className="w-fit min-h-6 cursor-pointer text-xs text-accent hover:underline">Raw value</summary>
                <pre tabIndex={0} aria-label="Raw value" className="max-h-40 overflow-auto border border-line bg-panel p-2 font-mono text-xs whitespace-pre-wrap wrap-anywhere">{JSON.stringify(row.raw, null, 2)}</pre>
              </details>
            </li>
          ))}
          {seen.length > 12 ? <li className="text-muted">And {seen.length - 12} more.</li> : null}
        </ul>
      </details>
      {thing ? (
        <p className="flex flex-wrap gap-x-4">
          <Link to={archiveLink(topic)} className="inline-block min-h-6 text-accent underline">In your archive<span className="sr-only">: {topic}</span></Link>
          <Link to={alertLink({ kind: "headline", subject: topic })} className="inline-block min-h-6 text-accent underline">Set an alert<span className="sr-only"> for {topic}</span></Link>
        </p>
      ) : null}
    </li>
  );
}

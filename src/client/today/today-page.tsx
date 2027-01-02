import { useQueries, useQuery } from "@tanstack/react-query";
import { useEffect, useId, type ReactNode } from "react";
import { Link, Navigate, useLocation } from "react-router";
import { sliceTime } from "../../shared/headlines";
import type { Session } from "../../shared/api";
import { CHECKS } from "../../shared/watchlist";
import { itemEntry, type Entry } from "../ai/explain";
import { Overview } from "../ai/overview";
import { alertsQuery } from "../alerts/data";
import { archiveQuery } from "../archive/data";
import { casesQuery } from "../cases/data";
import { ErrorNotice } from "../components/error-notice";
import { PriceChange } from "../components/price-change";
import { StatusLabel } from "../components/status";
import { describeAge, Time } from "../components/time";
import { findMatches } from "../find/match";
import { archiveLink, countryLink } from "../lib/commands";
import { placesQuery, quotesQuery, sessionQuery } from "../lib/queries";
import { recent } from "../lib/saved";
import { headlinesQuery, layerQuery } from "../map/layers";
import type { MapItem } from "../map/parse";
import { changeText, direction, price, signed } from "../monitor/data";
import { seriousQuery } from "../monitor/panels";
import { useLinks, watchlistQuery } from "../watchlist/data";
import { BIG_MOVE, SMALL_MOVE, followed, moves, seenNow, shownUpTo, useLook, warNewsQuery, why } from "./data";

const DAY_MS = 86_400_000;
/** The sources of events and the archive are not asked about more than this. */
const LONGEST_DAYS = 7;
const MOST_COUNTRIES = 5;
const link = "text-accent underline";

/** The first page: what changed since the analyst last caught up. */
export function TodayPage() {
  const { hash } = useLocation();
  const session = useQuery(sessionQuery);
  // The map was the first page before, and its views are in bookmarks.
  if (/[#&](?:lat|layers|overlay|range)=/.test(hash)) return <Navigate to={`/map${hash}`} replace />;
  if (session.error) return <div className="p-4"><ErrorNotice title="Today could not be loaded" error={session.error} onRetry={() => void session.refetch()} /></div>;
  return session.data ? <Today session={session.data} /> : <p role="status" className="p-4 text-muted">Loading…</p>;
}

interface Part {
  title: string;
  /** What to ask again when it fails. */
  query: { error: Error | null; isPending: boolean; refetch: () => unknown };
  /** Undefined when there is nothing new. */
  content: ReactNode;
  /** What having nothing new means. */
  quiet: ReactNode;
  problems?: string[];
}

function Today({ session }: { session: Session }) {
  const owner = session.signInMethod !== "guest";
  const { query: lookNow, save } = useLook(owner);
  const look = lookNow.data;
  const alerts = useQuery({ ...alertsQuery, enabled: owner });
  const watchlist = useQuery({ ...watchlistQuery, enabled: owner });
  const cases = useQuery({ ...casesQuery, enabled: owner });
  const quotes = useQuery(quotesQuery);
  const control = useQuery(layerQuery("control", "7d"));
  const serious = useQuery(seriousQuery);
  const headlines = useQuery(headlinesQuery);
  const places = useQuery(placesQuery);
  const before = recent.use();
  const { links } = useLinks();

  // Moves on as data arrives, so that what is shown does not shift in between.
  const now = Math.max(lookNow.dataUpdatedAt, serious.dataUpdatedAt, headlines.dataUpdatedAt, quotes.dataUpdatedAt);
  const known = !lookNow.isPending;
  // On the first visit the last day stays on the page, although the start has just been saved.
  const began = look === null || (save.data !== undefined && save.variables.first);
  const since = look && !began ? Date.parse(look.at) : now - DAY_MS;
  const from = Math.max(since, now - LONGEST_DAYS * DAY_MS);
  const { symbols, countries: codes } = followed(links, alerts.data);
  const countries = codes.slice(0, MOST_COUNTRIES).map((code) => ({ code, name: places.data?.find((place) => place.code === code)?.name ?? code }));
  const day = (time: number) => new Date(time).toISOString().slice(0, 10);
  const saved = useQueries({ queries: countries.map(({ name }) => ({ ...archiveQuery({ text: name, from: day(from), to: day(now) }), enabled: owner && places.data !== undefined && known })) });
  const maps = control.data?.wars;
  const warNews = useQuery({ ...warNewsQuery(maps ?? [], look?.seen.wars?.values ?? {}), enabled: maps !== undefined && known });

  // The first time there is nothing to compare with, so what is here now becomes the start.
  const ready = !quotes.isPending && !control.isPending;
  const { mutate, isIdle } = save;
  const catchUp = () => { mutate({ now: { seen: seenNow(look?.seen, quotes.data?.quotes, maps, new Date().toISOString()), ...shownUpTo(alerts.data, watchlist.data) }, first: false }); };
  const first = look === null && ready && isIdle;
  const start = JSON.stringify(first ? seenNow(undefined, quotes.data?.quotes, maps, new Date(now).toISOString()) : null);
  useEffect(() => {
    const seen = JSON.parse(start) as ReturnType<typeof seenNow> | null;
    if (seen && isIdle) mutate({ now: { seen, alertsUpTo: null, changesUpTo: null }, first: true });
  }, [start, isIdle, mutate]);

  const hits = alerts.data?.hits.filter(({ seen }) => !seen) ?? [];
  const changes = watchlist.data?.changes.filter(({ seen }) => !seen) ?? [];
  const broken = watchlist.data?.items.flatMap(({ checks }) => checks.filter(({ problem }) => problem !== null)).length ?? 0;
  const stuck = alerts.data?.rules.filter(({ problem }) => problem !== null).length ?? 0;
  const moved = moves(quotes.data?.quotes ?? [], look?.seen.prices?.values ?? {}, symbols);
  const events = (serious.data?.items ?? []).filter(({ time }) => time !== undefined && time > from).sort((a, b) => b.weight - a.weight || (b.time ?? 0) - (a.time ?? 0));
  const news = [...(headlines.data?.items ?? [])].sort((a, b) => (b.time ?? 0) - (a.time ?? 0)).slice(0, 6);

  const abroad = countries.map(({ code, name }, index) => {
    const found = (saved[index]?.data?.results ?? []).filter(({ slice }) => sliceTime(slice) > from).map((row): MapItem => ({
      id: row.url, title: row.title, weight: 0, link: row.url, time: sliceTime(row.slice), facts: [["Published by", row.outlet]], sourceName: "GDELT", sourceUrl: row.sourceUrl, retrievedAt: row.retrievedAt,
      raw: { title: row.title, url: row.url, outletName: row.outlet, date: row.date },
    }));
    const here = [...new Map([...found, ...(headlines.data?.items ?? [])].map((item) => [item.id, item])).values()];
    // Whole words, so that Niger does not bring in Nigeria.
    const match = (items: MapItem[], label: string) => { const { items: hit, partial } = findMatches(items.map((item) => ({ label, item })), name); return partial ? [] : hit.map(({ item }) => item); };
    return { code, name, items: [...match(events, "Event"), ...match(here, "Headline")] };
  });
  const named = abroad.filter(({ items }) => items.length > 0);
  const savedState = { error: saved.find(({ error }) => error)?.error ?? places.error, isPending: (owner && saved.some(({ isPending }) => isPending)) || places.isPending, refetch: () => { void places.refetch(); saved.filter(({ error }) => error).forEach((query) => void query.refetch()); } };

  const parts: Part[] = [
    ...(owner ? [
      {
        title: "Alerts", query: alerts, problems: stuck > 0 ? [`${stuck} of your alerts could not be checked. The Alerts page says why.`] : [],
        content: hits.length > 0 ? <List all="/alerts" more={(alerts.data?.unseen ?? 0) - 5}>{hits.slice(0, 5).map((hit) => <Item key={hit.id} {...hit} to={hit.link} />)}</List> : undefined,
        quiet: alerts.data?.rules.length === 0 ? <>You have not set any. <Link to="/alerts" className={link}>Set an alert</Link></> : "None went off.",
      },
      {
        title: "Watched domains and CVEs", query: watchlist, problems: broken > 0 ? [`${broken} of the daily checks did not fully work. The Watchlist page says why.`] : [],
        content: changes.length > 0 ? <List all="/watchlist" more={(watchlist.data?.unseen ?? 0) - 5}>{changes.slice(0, 5).map(({ id, indicator, kind, detectedAt, sourceUrl, before: was, after, raw }) => (
          <Item key={id} title={`${indicator.value}: ${CHECKS[kind].label} changed`} to="/watchlist" sourceName={CHECKS[kind].source} sourceUrl={sourceUrl} retrievedAt={detectedAt} raw={{ before: was, after, raw }} />
        ))}</List> : undefined,
        quiet: watchlist.data?.items.length === 0 ? <>You watch none. <Link to="/watchlist" className={link}>Watch one</Link></> : "No changes found.",
      },
    ] : []),
    {
      title: "Countries you follow", query: savedState,
      content: named.length > 0 ? named.map(({ code, name, items }) => (
        <div key={code} className="pt-1.5">
          <h3 className="px-3 text-sm font-semibold"><Link to={countryLink(code)} className={link}>{name}</Link></h3>
          <List all={owner ? archiveLink(name) : countryLink(code)} about={name} more={items.length - 3}>{items.slice(0, 3).map((item) => <Item key={item.id} {...item} to={item.link} when={item.time} />)}</List>
        </div>
      )) : undefined,
      quiet: countries.length === 0 ? "You follow none. Open a country’s page and press Add to watchlist." : `No saved headline or serious event names ${countries.map(({ name }) => name).join(", ")}.`,
      problems: codes.length > MOST_COUNTRIES ? [`Only the first ${MOST_COUNTRIES} of your ${codes.length} countries are shown.`] : [],
    },
    {
      title: "Price moves", query: quotes,
      content: moved.length > 0 ? (
        <>
          <ul>{moved.map(({ quote, before: was, percent, followed: mine }) => (
            <li key={quote.instrument.symbol} className="flex flex-wrap items-baseline gap-x-3 border-t border-line px-3 py-1.5">
              <Link to={`/chart/${quote.instrument.symbol}`} className={`min-w-0 flex-1 basis-32 ${link}`}>{quote.instrument.name}</Link>
              <span className="font-mono text-sm">{price(was)} to {price(quote.last)}</span>
              <span className="font-mono text-sm"><PriceChange direction={direction(percent)}>{`${signed(percent)}%`}</PriceChange></span>
              <span className="w-full text-xs text-muted">Today {changeText(quote).text}{mine ? "" : ". You do not follow it, but it moved a lot"}</span>
            </li>
          ))}</ul>
          <p className="border-t border-line px-3 py-1.5 text-xs text-muted">From Kraken, compared with {look?.seen.prices ? <Time iso={look.seen.prices.at} /> : "before"}. Funds and shares are tokens that follow them.</p>
        </>
      ) : undefined,
      quiet: began || !look?.seen.prices ? "Nothing to compare with yet." : symbols.length === 0 ? `You follow none, and none moved ${BIG_MOVE}% or more. To follow one, open its chart and press Add to watchlist.` : `Those you follow moved less than ${SMALL_MOVE}%, and no other moved ${BIG_MOVE}% or more.`,
      problems: quotes.data?.problems ?? [],
    },
    {
      title: "Wars", query: { error: control.error ?? warNews.error, isPending: control.isPending || warNews.isPending, refetch: () => (control.error ? control.refetch() : warNews.refetch()) },
      content: (warNews.data?.news.length ?? 0) > 0 ? (
        <>
          {warNews.data?.news.map(({ war: { war }, changes: towns, edits }) => (
            <div key={war.id} className="pt-1.5">
              <h3 className="px-3 text-sm font-semibold"><Link to={`/map#lat=${war.at.lat}&lon=${war.at.lon}&zoom=${war.at.zoom}&layers=control`} className={link}>{war.name}</Link></h3>
              <ul>{towns.slice(0, 4).map(({ item, name, before: was, after }) => <Item key={item.id} title={`${name}: ${after}. Before, ${was}`} to={item.link} sourceName={item.sourceName} sourceUrl={item.sourceUrl} retrievedAt={item.retrievedAt} raw={{ before: was, after, now: item.raw }} />)}</ul>
              <p className="border-t border-line px-3 py-1.5 text-sm">{towns.length > 4 ? `${towns.length - 4} more changed. ` : ""}<a href={edits} target="_blank" rel="noopener noreferrer" className={link}>See the edits<span className="sr-only"> to the map of {war.name}</span></a></p>
            </div>
          ))}
          <p className="border-t border-line px-3 py-1.5 text-xs text-muted">Changes on Wikipedia’s maps since {look?.seen.wars ? <Time iso={look.seen.wars.at} /> : "before"}. Volunteers draw them from news reports, so a change can also be a correction.</p>
        </>
      ) : undefined,
      quiet: !began && look?.seen.wars ? "No town changed hands on the maps that could be compared." : "Nothing to compare with yet.",
      problems: [...(control.data?.problems ?? []), ...(warNews.data && warNews.data.missing.length > 0 ? [`The older map of ${warNews.data.missing.join(", ")} could not be read, so it was not compared.`] : [])],
    },
    {
      title: "Serious events", query: serious, problems: serious.data?.problems ?? [],
      content: events.length > 0 ? <List all="/panel/ALRT" more={events.length - 6}>{events.slice(0, 6).map((item) => <Item key={item.id} {...item} to={item.link} when={item.time} />)}</List> : undefined,
      quiet: "The sources that answered report no new one.",
    },
    {
      title: "Newest headlines", query: headlines, problems: headlines.data?.problems ?? [],
      content: news.length > 0 ? <List all="/panel/TOP" more={(headlines.data?.items.length ?? 0) - news.length}>{news.map((item) => <Item key={item.id} {...item} to={item.link} when={item.time} />)}</List> : undefined,
      quiet: "None in the newest quarter-hour matched.",
    },
  ];
  const pending = (part: Part) => part.query.isPending && !part.query.error;
  const waiting = lookNow.isPending || parts.some(pending);
  const failed = parts.filter(({ query }) => query.error);
  const shown = parts.filter(({ content }) => content !== undefined);
  const quiet = parts.filter((part) => part.content === undefined && !part.query.error && !pending(part));
  const problems = parts.flatMap(({ title, problems: list = [] }) => list.map((text) => ({ title, text })));
  const open = cases.data?.cases.filter(({ status }) => status === "open") ?? [];

  const entries: Entry[] = [
    ...named.flatMap(({ name, items }) => items.slice(0, 4).map((item) => itemEntry(`Countries followed, ${name}`, item))).slice(0, 14),
    ...(warNews.data?.news ?? []).flatMap(({ war, changes: towns }) => towns.slice(0, 3).map(({ item, name, before: was, after }) => itemEntry("Wars", { ...item, title: `${war.war.name}, ${name}: ${after}. Before, ${was}` }))).slice(0, 12),
    ...moved.slice(0, 8).map(({ quote, percent }): Entry => ({
      id: `price ${quote.instrument.symbol}`, title: `${quote.instrument.name}: ${signed(percent)}%`, sourceUrl: quote.sourceUrl, retrievedAt: quote.retrievedAt, text: `Prices, Kraken: ${quote.instrument.name} went ${signed(percent)}% to ${price(quote.last)}`,
    })),
    ...events.slice(0, 6).map((item) => itemEntry("Serious events", item)),
    ...news.map((item) => itemEntry("Newest headlines", item)),
  ];

  const done = (
    <button type="button" onClick={catchUp} disabled={waiting || save.isPending || !look} className="min-h-10 border border-accent bg-accent px-4 font-medium text-panel hover:underline disabled:cursor-default disabled:border-line disabled:bg-page disabled:text-muted disabled:no-underline">
      {save.isPending ? "Saving…" : "I’m caught up"}
    </button>
  );

  return (
    <div className="mx-auto max-w-6xl px-3 py-4 md:px-6">
      <title>Today | Darshan</title>
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
        <div>
          <h1 className="text-2xl font-semibold">Today</h1>
          <p className="text-muted">
            {lookNow.error ? "Darshan could not read when you last caught up, so this shows the last day."
              : look && !began ? <>Since you last caught up, {describeAge(look.at)} (<Time iso={look.at} />)</>
              : began ? "The last day. Darshan starts keeping track now, so next time you see what changed." : "Loading…"}
          </p>
          {since < from ? <p className="text-sm text-muted">Headlines and events go back {LONGEST_DAYS} days.</p> : null}
        </div>
        {done}
      </div>
      <div role="status">
        {waiting ? <p className="mt-2 text-sm text-muted">Still loading {parts.filter(pending).map(({ title }) => title.toLowerCase().replace("cves", "CVEs")).join(", ") || "your last visit"}…</p> : null}
        {save.error ? <p className="mt-2 border-l-4 border-bad pl-3">That could not be saved. {why(save.error)}</p> : null}
      </div>
      {failed.length + problems.length > 0 || lookNow.error ? (
        <ul aria-label="What is missing" className="mt-3 space-y-0.5 text-sm">
          {lookNow.error ? <li><StatusLabel tone="bad">Unavailable</StatusLabel> Your last visit. {why(lookNow.error)} <button type="button" onClick={() => void lookNow.refetch()} className={`min-h-6 ${link}`}>Try again</button></li> : null}
          {failed.map(({ title, query, content }) => <li key={title}><StatusLabel tone="bad">{content === undefined ? "Unavailable" : "Update failed"}</StatusLabel> {title}. {why(query.error)} <button type="button" onClick={() => void query.refetch()} className={`min-h-6 ${link}`}>Try again<span className="sr-only"> with {title}</span></button></li>)}
          {problems.map(({ title, text }) => <li key={text}><StatusLabel tone="warn">Incomplete</StatusLabel> {title}. {text}</li>)}
        </ul>
      ) : null}

      <Overview
        ask={{ key: "today", kind: "overview", about: "What is new for one reader since they last looked. Each item starts with its group: countries the reader follows, towns that changed hands on Wikipedia’s war maps, price changes since the last look, serious events worldwide, and the newest headlines.", entries: waiting ? undefined : entries }}
        waiting={waiting} className="mt-4"
      />
      {owner ? <p className="mt-1 text-xs text-muted">Your alerts, watched domains and CVEs, cases and searches are never sent to an AI.</p> : null}

      <div className="mt-4 gap-4 lg:columns-2">
        {shown.map(({ title, content }) => <Box key={title} title={title}>{content}</Box>)}
        {open.length + before.length > 0 || cases.error ? (
          <Box title="Pick up where you left off">
            {cases.error ? <p className="border-t border-line px-3 py-1.5 text-sm"><StatusLabel tone="bad">Unavailable</StatusLabel> Your cases. {why(cases.error)}</p> : null}
            <ul>
              {open.slice(0, 3).map(({ id, title, findings, updatedAt }) => <li key={id} className="border-t border-line px-3 py-1.5"><Link to={`/cases/${id}`} className={`wrap-anywhere ${link}`}>{title}</Link><span className="block text-xs text-muted">Case with {findings} {findings === 1 ? "finding" : "findings"}, changed {describeAge(updatedAt)}</span></li>)}
              {before.slice(0, 5).map(({ title, to }) => <li key={to} className="border-t border-line px-3 py-1.5"><Link to={to} className={`wrap-anywhere ${link}`}>{title}</Link><span className="block text-xs text-muted">Recent search on this device</span></li>)}
            </ul>
          </Box>
        ) : null}
        {quiet.length > 0 ? (
          <Box title="Nothing new">
            <dl>{quiet.map(({ title, quiet: text }) => <div key={title} className="border-t border-line px-3 py-1.5 text-sm"><dt className="font-medium">{title}</dt><dd className="text-muted">{text}</dd></div>)}</dl>
          </Box>
        ) : null}
      </div>
      {/* On a phone the other one is far up by now. */}
      <div className="lg:hidden">{done}</div>
      <p className="mt-2 text-xs text-muted">{owner ? "Headlines are saved only while Darshan is open, so some about your countries can be missing. " : ""}What is here stays until you press “I’m caught up”.</p>
    </div>
  );
}

function Box({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="frame mb-4 break-inside-avoid bg-panel">
      <header className="title-bar px-3 py-1"><h2 id={id} className="text-sm font-semibold">{title}</h2></header>
      {children}
    </section>
  );
}

function List({ all, more, about, children }: { all: string; more: number; about?: string; children: ReactNode }) {
  return (
    <>
      <ul>{children}</ul>
      {more > 0 ? <p className="border-t border-line px-3 py-1.5 text-sm"><Link to={all} className={link}>{more.toLocaleString("en")} more{about ? <span className="sr-only"> about {about}</span> : null}</Link></p> : null}
    </>
  );
}

function Item({ title, to, when, sourceName, sourceUrl, retrievedAt, raw }: { title: string; to?: string | null | undefined; when?: number | undefined; sourceName: string; sourceUrl: string; retrievedAt: string; raw: unknown }) {
  return (
    <li className="border-t border-line px-3 py-1.5">
      <p className="wrap-anywhere">{to?.startsWith("/") ? <Link to={to} className={link}>{title}</Link> : to && /^https?:/.test(to) ? <a href={to} target="_blank" rel="noopener noreferrer" className={link}>{title}</a> : title}</p>
      <details className="text-xs text-muted">
        <summary className="min-h-6 w-fit cursor-pointer py-1">{sourceName}, {describeAge(when === undefined ? retrievedAt : new Date(when).toISOString())}</summary>
        <p className="wrap-anywhere">{sourceUrl}<br />Retrieved <Time iso={retrievedAt} /></p>
        <pre tabIndex={0} aria-label="Raw value" className="mt-1 max-h-40 overflow-auto font-mono whitespace-pre-wrap wrap-anywhere">{JSON.stringify(raw, null, 2)}</pre>
      </details>
    </li>
  );
}

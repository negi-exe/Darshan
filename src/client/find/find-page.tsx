import { useMutation, useQueries, useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Link, useLocation } from "react-router";
import { briefingSchema } from "../../shared/map";
import { AiPoints } from "../components/ai-points";
import { StatusLabel } from "../components/status";
import { describeAge } from "../components/time";
import { ApiError, apiAsk } from "../lib/api";
import { aiQuery, placesQuery } from "../lib/queries";
import { Details } from "../map/details";
import { headlinesQuery, LAYER_IDS, layerOf, layerQuery, type LayerId } from "../map/layers";
import type { MapItem } from "../map/parse";
import type { Row } from "../monitor/data";
import { exploitedQuery, outbreaksQuery } from "../monitor/panels";
import { findMatches, mix, type Found } from "./match";
import { suggest } from "./suggest";

const SEARCHED = LAYER_IDS.filter((id) => layerOf(id).group === "Events" || ["control", "displaced", "launches", "nuclear", "bases", "spaceports", "waterways"].includes(id));
const SHOWN = 100;
/** What the Worker accepts for one question. */
const FOR_AI = 60;

const fromRow = (row: Row, sourceName: string, day: string): MapItem => {
  const time = Date.parse(day);
  return { id: row.id, title: row.title, weight: 0, facts: row.facts, ...(row.link ? { link: row.link } : {}), ...(Number.isNaN(time) ? {} : { time }), sourceName, sourceUrl: row.sourceUrl, retrievedAt: row.retrievedAt, raw: row.raw };
};
const day = (row: Row) => (typeof row.cells[0] === "string" ? row.cells[0] : "");

/** Everything the map and the monitor know, in one list. */
function useLiveData() {
  const layers = useQueries({ queries: SEARCHED.map((id) => layerQuery(id, "7d")) });
  const headlines = useQuery(headlinesQuery);
  const exploited = useQuery(exploitedQuery);
  const outbreaks = useQuery(outbreaksQuery);
  const sources = [
    ...layers.map((query, index) => ({ name: layerOf(SEARCHED[index] as LayerId).label, query })),
    { name: "News headlines", query: headlines }, { name: "Exploited vulnerabilities", query: exploited }, { name: "Disease outbreaks", query: outbreaks },
  ];
  const updated = sources.map(({ query }) => query.dataUpdatedAt).join();
  const all = useMemo((): Found[] => [
    ...SEARCHED.flatMap((layer, index) => (layers[index]?.data?.items ?? []).map((item) => ({ label: layerOf(layer).label, layer, item }))),
    ...(headlines.data?.items ?? []).map((item) => ({ label: "News headlines", item })),
    ...(exploited.data?.rows ?? []).map((row) => ({ label: "Exploited vulnerabilities", item: { ...fromRow(row, "CISA", day(row)), title: `${row.id}, ${row.title}` } })),
    ...(outbreaks.data?.rows ?? []).map((row) => ({ label: "Disease outbreaks", item: fromRow(row, "World Health Organization", day(row)) })),
    // "updated" stands for the query results, which are new objects on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [updated]);
  return { all, waiting: sources.filter(({ query }) => query.isPending).map(({ name }) => name), failed: sources.filter(({ query }) => query.error) };
}

export function FindPage() {
  const { hash } = useLocation();
  let text = "";
  try {
    text = decodeURIComponent(hash.slice(1)).trim().slice(0, 300);
  } catch {
    // A damaged link is the same as no search.
  }
  return text ? <Results key={text} text={text} /> : (
    <>
      <title>Live search | Darshan</title>
      <h1 className="text-2xl font-semibold">Search the live data</h1>
      <p className="mt-2 max-w-prose">Type a place, topic or question in the box above, such as “earthquakes in Japan” or “what happened in Sudan today?”.</p>
    </>
  );
}

function Results({ text }: { text: string }) {
  const { all, waiting, failed } = useLiveData();
  const places = useQuery(placesQuery);
  const [open, setOpen] = useState<Found>();
  const { items, partial } = useMemo(() => findMatches(all, text), [all, text]);
  const direct = suggest(text, places.data ?? []).filter(({ kind }) => kind !== "Search");
  return (
    <div className="max-w-5xl">
      {/* Not the search itself: titles end up in browser history and screen shares. */}
      <title>Live search | Darshan</title>
      <p className="text-sm text-muted">Live data</p>
      <h1 className="text-xl font-medium wrap-anywhere">{text}</h1>
      {direct.length > 0 ? (
        <nav aria-label="Go to" className="mt-3">
          <ul className="flex flex-wrap gap-2">
            {direct.map(({ kind, title, to }) => <li key={to}><Link to={to} className="block border border-line bg-panel px-2.5 py-1 text-sm hover:bg-accent-soft"><span className="text-muted">{kind}</span> <span className="text-accent">{title}</span></Link></li>)}
          </ul>
        </nav>
      ) : null}

      <Ask text={text} matches={items} all={all} waiting={waiting.length > 0} onOpen={setOpen} />

      {open ? <div className="mt-5 border border-line bg-panel"><Details key={`${open.label} ${open.item.id}`} item={open.item} label={open.label} canLookUp={!open.layer || open.layer === "reports"} mapLayer={open.layer} onClose={() => { setOpen(undefined); }} /></div> : null}

      <section aria-label="Matches" className="mt-6">
        <h2 className="font-semibold">Matches</h2>
        <div className="mt-1 space-y-1 text-sm">
          {waiting.length > 0 ? <p role="status" className="text-muted">Still loading {waiting.length === 1 ? waiting[0] : `${waiting.length} sources`}…</p> : null}
          {failed.map(({ name, query }) => <p key={name}><StatusLabel tone="bad">{query.data ? "Update failed" : "Not searched"}</StatusLabel> {name}. {query.error instanceof ApiError ? query.error.message : ""} <button type="button" onClick={() => void query.refetch()} className="min-h-6 text-accent underline">Try again<span className="sr-only"> with {name}</span></button></p>)}
        </div>
        {items.length > 0 ? (
          <>
            <p className="mt-1 text-sm text-muted">{partial ? "Nothing has every word. These have some of them. " : ""}{items.length > SHOWN ? `Newest ${SHOWN} of ${items.length.toLocaleString("en")}.` : `${items.length} found.`}</p>
            <ul className="mt-2 border-b border-line bg-panel">
              {items.slice(0, SHOWN).map((found) => (
                <li key={`${found.label} ${found.item.id}`} className="border-t border-line">
                  <button type="button" onClick={() => { setOpen(found); }} className="block w-full px-3 py-1.5 text-left text-sm/5 hover:bg-accent-soft">
                    <span className="block wrap-anywhere">{found.item.title}</span>
                    <span className="block text-xs text-muted">{found.label}, {found.item.sourceName}{found.item.time === undefined ? "" : `, ${describeAge(new Date(found.item.time).toISOString())}`}</span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        ) : waiting.length === 0 ? (
          <p className="mt-2 max-w-prose">Nothing in the live data matches. It covers only what the map and the monitor load: about a week of events and the newest quarter-hour of news.</p>
        ) : null}
      </section>
    </div>
  );
}

function Ask({ text, matches, all, waiting, onOpen }: { text: string; matches: Found[]; all: Found[]; waiting: boolean; onOpen: (found: Found) => void }) {
  const ai = useQuery(aiQuery);
  const ask = useMutation({
    mutationFn: async (used: Found[]) => {
      const items = used.map(({ item }, index) => ({ id: index + 1, text: `${item.sourceName}${item.time === undefined ? "" : ` (${new Date(item.time).toISOString().slice(0, 16)})`}: ${item.title}`.slice(0, 300) }));
      return { answer: await apiAsk("/api/briefing", { items, question: text }, briefingSchema), used };
    },
  });
  // A broad question matches no words, so the most serious items stand in.
  const chosen = matches.length > 0 ? mix(matches, FOR_AI) : mix(all.filter(({ item }) => item.weight >= 2 || item.sourceName === "GDELT"), FOR_AI);
  const services = ai.data?.services ?? [];
  return (
    <section aria-label="Ask the AI" className="mt-5 border border-line bg-panel px-4 py-3">
      {ai.data && services.length === 0 ? <p className="text-sm text-muted">No AI service is set up here, so questions can’t be answered. The matches below still work.</p> : (
        <>
          <button
            type="button"
            disabled={ask.isPending || waiting || chosen.length === 0 || !ai.data}
            onClick={() => { ask.mutate(chosen); }}
            className="min-h-9 border border-accent bg-accent px-3 font-medium text-panel hover:underline disabled:cursor-default disabled:border-line disabled:bg-page disabled:text-muted disabled:no-underline"
          >
            {ask.isPending ? "Asking…" : waiting ? "Waiting for sources…" : "Ask the AI this"}
          </button>
          <p className="mt-2 text-sm text-muted">
            Sends your text and {chosen.length} {matches.length > 0 ? "matching" : "of the most serious"} titles to {services.length > 0 ? services.join(", or if that fails to ") : "the AI service"}. Nothing is sent until you select it.
          </p>
        </>
      )}
      <div role="status">{[ask.error, ai.error].map((error, index) => (error ? <p key={index} className="mt-2 border-l-4 border-bad pl-3">{error instanceof ApiError ? error.message : "The question could not be answered."}</p> : null))}</div>
      {ask.data ? <div className="mt-3"><AiPoints label="AI answer" answer={ask.data.answer} titles={ask.data.used.map(({ item }) => item.title)} onSource={(index) => { const found = ask.data.used[index]; if (found) onOpen(found); }} /></div> : null}
    </section>
  );
}

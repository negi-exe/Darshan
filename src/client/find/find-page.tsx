import { useMutation, useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Link, useLocation } from "react-router";
import { briefingSchema } from "../../shared/map";
import { AiPoints } from "../components/ai-points";
import { StatusLabel } from "../components/status";
import { describeAge } from "../components/time";
import { ApiError, apiAsk } from "../lib/api";
import { aiQuery, placesQuery } from "../lib/queries";
import { Details } from "../map/details";
import { useLiveData } from "./live";
import { findMatches, keywords, mix, type Found } from "./match";
import { useOwner } from "../guests/guests";
import { archiveLink } from "../lib/commands";
import { findLink, readScope, SCOPES, type Scope } from "./places";
import { CompanyResults, RemoteResults } from "./remote";
import { suggest } from "./suggest";

const SHOWN = 100;
/** What the Worker accepts for one question. */
const FOR_AI = 60;

export function FindPage() {
  const { hash } = useLocation();
  let text = "";
  try {
    text = decodeURIComponent(hash.slice(1)).trim().slice(0, 300);
  } catch {
    // A damaged link is the same as no search.
  }
  const { scope, text: words } = readScope(text);
  if (text && scope !== "all") return <Scoped key={text} scope={scope} text={words} />;
  return text ? <Results key={text} text={text} /> : (
    <>
      <title>Live search | Darshan</title>
      <h1 className="text-2xl font-semibold">Search the live data</h1>
      <p className="mt-2 max-w-prose">Type a place, topic or question in the box above, such as “earthquakes in Japan” or “what happened in Sudan today?”.</p>
    </>
  );
}

/** Narrows or widens the same words. */
function ScopeBar({ scope, text }: { scope: Scope; text: string }) {
  return (
    <nav aria-label="Where to search" className="mt-3">
      <ul className="flex flex-wrap gap-1">
        {(Object.keys(SCOPES) as Scope[]).map((id) => (
          <li key={id}><Link to={findLink(`${SCOPES[id].prefix}${text}`)} aria-current={id === scope ? "page" : undefined} className="flex min-h-8 items-center gap-1.5 border border-line bg-panel px-2.5 text-sm hover:bg-accent-soft aria-[current=page]:border-accent aria-[current=page]:text-accent">{SCOPES[id].prefix ? <span className="font-mono text-xs text-muted">{SCOPES[id].prefix}</span> : null}{SCOPES[id].name}</Link></li>
        ))}
      </ul>
    </nav>
  );
}

function Scoped({ scope, text }: { scope: Exclude<Scope, "all">; text: string }) {
  return (
    <div className="max-w-5xl">
      <title>Search | Darshan</title>
      <p className="text-sm text-muted">{SCOPES[scope].name}</p>
      <h1 className="text-xl font-medium wrap-anywhere">{text}</h1>
      <ScopeBar scope={scope} text={text} />
      <div className="mt-5">{scope === "companies" ? <CompanyResults text={text} /> : <RemoteResults scope={scope} text={text} />}</div>
    </div>
  );
}

function Results({ text }: { text: string }) {
  const owner = useOwner();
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
      <ScopeBar scope="all" text={text} />
      {owner ? <p className="mt-2 text-sm"><Link to={archiveLink(text)} className="text-accent underline">Search the headline archive for this</Link></p> : null}
      {direct.length > 0 ? (
        <nav aria-label="Go to" className="mt-3">
          <ul className="flex flex-wrap gap-2">
            {direct.map(({ kind, title, to }) => <li key={to}><Link to={to} className="block border border-line bg-panel px-2.5 py-1 text-sm hover:bg-accent-soft"><span className="text-muted">{kind}</span> <span className="text-accent">{title}</span></Link></li>)}
          </ul>
        </nav>
      ) : null}

      {owner ? <Ask text={text} matches={items} all={all} waiting={waiting.length > 0} onOpen={setOpen} /> : null}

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
      <Elsewhere text={text} />
    </div>
  );
}

/** Asks the outside sources by itself for a name. A sentence is sent only when the analyst says so. */
function Elsewhere({ text }: { text: string }) {
  const [asked, setAsked] = useState(!text.includes("?") && text.length >= 2 && text.split(/\s+/).length <= 4 && keywords(text).length > 0);
  return (
    <section aria-label="Other sources" className="mt-8 space-y-4">
      <h2 className="font-semibold">Companies, places, vulnerabilities and notices</h2>
      {asked ? (
        <>
          <CompanyResults text={text} />
          <RemoteResults scope="places" text={text} />
          <RemoteResults scope="vulnerabilities" text={text} />
          <RemoteResults scope="rules" text={text} />
        </>
      ) : (
        <p className="text-sm"><button type="button" onClick={() => { setAsked(true); }} className="mr-2 min-h-8 border border-line bg-panel px-2.5 font-medium text-accent hover:bg-accent-soft">Search these too</button> Sends your text to GLEIF, Open-Meteo, NVD and the US Federal Register.</p>
      )}
    </section>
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

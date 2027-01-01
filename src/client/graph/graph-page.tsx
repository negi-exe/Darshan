import { useQueries, useQuery, type UseQueryResult } from "@tanstack/react-query";
import { lazy, Suspense, useMemo, useState, type SubmitEvent } from "react";
import { useLocation, useNavigate } from "react-router";
import { detectIndicator, type Indicator, type IndicatorType } from "../../shared/indicator";
import { covers, type LookupResponse, type SourceInfo } from "../../shared/lookup";
import { DetailDrawer } from "../components/detail-drawer";
import { ErrorNotice } from "../components/error-notice";
import { PivotLink } from "../components/pivot-link";
import { answered } from "../components/source-panel";
import { StatusLabel } from "../components/status";
import { describeAge } from "../components/time";
import { graphLink } from "../lib/commands";
import { describeType, typeName } from "../lib/indicator-names";
import { lookupQuery, sourcesQuery } from "../lib/queries";
import { readResultsHash } from "../lib/results-link";
import { buildGraph, keyOf, MOST_EXPANDED, MOST_NODES, readExpanded, relation, withoutKinds, type Answer, type Graph, type GraphEdge, type Reason } from "./build";
import { Shape } from "./looks";

// The graph library is large, so it loads only with a graph.
const Drawing = lazy(() => import("./drawing"));

export function GraphPage() {
  const { hash } = useLocation();
  const target = readResultsHash(hash);
  return (
    <div className="max-w-7xl">
      {/* Not the search itself: titles end up in browser history and screen shares. */}
      <title>Graph | Darshan</title>
      <h1 className="text-2xl font-semibold">Relationship graph</h1>
      <p className="mt-1 max-w-prose text-muted">Shows what the sources connect to a domain, address, network or other search. Select something in the graph to ask about it too. A link means a source names both together. It does not prove the same owner.</p>
      <StartForm />
      {target.ok ? <Explorer key={keyOf(target.indicator)} start={target.indicator} /> : hash.length > 1 ? <p role="alert" className="mt-4 text-bad">{target.message}</p> : null}
    </div>
  );
}

function StartForm() {
  const navigate = useNavigate();
  const [problem, setProblem] = useState<string>();
  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const text = new FormData(event.currentTarget).get("start");
    const found = detectIndicator(typeof text === "string" ? text : "");
    setProblem(found.ok ? undefined : found.message);
    if (found.ok) void navigate(graphLink(found.indicator));
  };
  return (
    <form aria-label="Start a graph" onSubmit={submit} className="mt-4 flex flex-wrap items-end gap-3">
      <label className="block min-w-0 flex-1 basis-60 sm:max-w-sm"><span className="block text-sm text-muted">Start from</span>
        <input type="text" name="start" required maxLength={2_048} placeholder="debian.org" autoComplete="off" autoCapitalize="none" spellCheck={false} aria-invalid={problem !== undefined} aria-describedby={problem ? "start-problem" : undefined} className="min-h-9 w-full border border-muted bg-page px-2 font-mono" />
      </label>
      <button type="submit" className="min-h-9 border border-line bg-panel px-3 font-medium text-accent hover:bg-accent-soft">Draw</button>
      {problem ? <p id="start-problem" role="alert" className="basis-full text-bad">{problem}</p> : null}
    </form>
  );
}

interface Ask { about: Indicator; source: SourceInfo; main?: Ask | undefined }
const idOf = ({ about, source }: Ask) => `${keyOf(about)} ${source.id}`;

/** Asks every source that knows each expanded node, with the same requests and answers as the results page. */
function useAnswers(expanded: readonly Indicator[]) {
  const sources = useQuery(sourcesQuery);
  const asks = useMemo(() => expanded.flatMap((about): Ask[] => {
    const own = (sources.data?.sources ?? []).filter((source) => source.configured && !source.manualOnly && covers(source, about));
    return own.map((source) => {
      const main = own.find(({ id }) => id === source.fallbackFor);
      return { about, source, ...(main ? { main: { about, source: main } } : {}) };
    });
  }), [expanded, sources.data]);
  const mains = asks.filter(({ main }) => !main);
  const first = useQueries({ queries: mains.map(({ about, source }) => lookupQuery(source.id, about)) });
  const results = new Map<string, UseQueryResult<LookupResponse>>(mains.map((ask, index) => [idOf(ask), first[index] as UseQueryResult<LookupResponse>]));
  // A stand-in is asked only when its main source did not answer.
  const spares = asks.filter(({ main }) => {
    const result = main && results.get(idOf(main));
    return result !== undefined && !result.isFetching && (result.isError || (result.data !== undefined && !answered(result.data)));
  });
  const second = useQueries({ queries: spares.map(({ about, source }) => lookupQuery(source.id, about)) });
  spares.forEach((ask, index) => { results.set(idOf(ask), second[index] as UseQueryResult<LookupResponse>); });
  return { sources, asks, results };
}

function Explorer({ start }: { start: Indicator }) {
  const location = useLocation();
  const navigate = useNavigate();
  // The parts of the state are compared as text, because each visit to the history makes new objects.
  const kept = JSON.stringify(readExpanded(location.state, start));
  const expanded = useMemo(() => JSON.parse(kept) as Indicator[], [kept]);
  const { sources, asks, results } = useAnswers(expanded);
  const [chosen, setChosen] = useState(keyOf(start));
  const [open, setOpen] = useState<Reason>();
  const [hidden, setHidden] = useState<ReadonlySet<IndicatorType>>(new Set());

  const states = asks.map((ask) => ({ ask, result: results.get(idOf(ask)) }));
  const version = states.map(({ result }) => result?.dataUpdatedAt ?? 0).join();
  const graph = useMemo(
    () => buildGraph(expanded, states.flatMap(({ ask, result }): Answer[] => (result?.data && "findings" in result.data ? [{ about: ask.about, sourceId: ask.source.id, linksOpen: ask.source.linksOpen, findings: result.data.findings }] : []))),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- version changes exactly when an answer does
    [expanded, version],
  );
  const shown = useMemo(() => withoutKinds(graph, hidden), [graph, hidden]);
  const waiting = states.filter(({ result }) => result?.isFetching).length;
  // Stale and partial answers are in the graph, but they are not the whole answer.
  const failed = states.filter(({ result }) => result && !result.isFetching && (result.isError || (result.data && !answered(result.data)) || (result.data && "warnings" in result.data && result.data.warnings.length > 0)));

  const expand = (indicator: Indicator) => {
    setChosen(keyOf(indicator));
    if (expanded.length >= MOST_EXPANDED || expanded.some((known) => keyOf(known) === keyOf(indicator))) return;
    void navigate(location.hash, { state: { expanded: [...expanded, indicator].map(({ value }) => value) } });
  };
  const choose = (key: string) => { const node = graph.nodes.get(key); if (node) expand(node.indicator); };
  const node = graph.nodes.get(chosen) ?? graph.nodes.get(keyOf(start));
  const linksHere = graph.edges.filter(({ from, to }) => from === node?.key || to === node?.key).length;
  const counts = Map.groupBy(graph.nodes.values(), ({ indicator }) => indicator.type);

  return (
    <div className="mt-5">
      {sources.error ? <ErrorNotice title="Sources could not be loaded" error={sources.error} onRetry={() => void sources.refetch()} /> : null}
      <div role="status" className="mb-2 space-y-1">
        <p>{graph.nodes.size} {graph.nodes.size === 1 ? "thing" : "things"}, {graph.edges.length} {graph.edges.length === 1 ? "link" : "links"}.{waiting > 0 ? ` Waiting for ${waiting} ${waiting === 1 ? "answer" : "answers"}…` : ""}</p>
        {graph.leftOut > 0 ? <p><StatusLabel tone="warn">Full</StatusLabel> A graph holds {MOST_NODES} things. {graph.leftOut.toLocaleString("en")} more were found and left out. Their sources’ results pages have them.</p> : null}
        {expanded.length >= MOST_EXPANDED ? <p><StatusLabel tone="warn">Limit reached</StatusLabel> {MOST_EXPANDED} things have been asked about. Start a new graph to go further.</p> : null}
        {sources.data && asks.length === 0 ? <p>No source covers this kind of search, so nothing was asked. That says nothing about it.</p> : null}
        {waiting === 0 && asks.length > 0 && graph.edges.length === 0 && failed.length === 0 ? <p>The sources answered and connect this to nothing else. That does not mean it is safe.</p> : null}
      </div>
      {failed.length > 0 ? (
        <details className="mb-3 border-l-4 border-warn bg-panel px-4 py-2">
          <summary className="cursor-pointer"><StatusLabel tone="warn">Incomplete</StatusLabel> {failed.length} {failed.length === 1 ? "answer is" : "answers are"} missing, old or partial, so links may be missing.</summary>
          <ul className="mt-2 space-y-1">{failed.map(({ ask, result }) => <li key={idOf(ask)} className="wrap-anywhere">{ask.source.name}, about <span className="font-mono text-[0.875em]">{ask.about.value}</span>: {describeFailure(result)} <button type="button" onClick={() => void result?.refetch()} className="min-h-6 text-accent underline">Try again<span className="sr-only">: {ask.source.name}, {ask.about.value}</span></button></li>)}</ul>
        </details>
      ) : null}
      <fieldset className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
        <legend className="sr-only">Kinds to show</legend>
        {[...counts].map(([type, some]) => (
          <label key={type} className="flex min-h-6 items-center gap-1.5">
            <input type="checkbox" checked={!hidden.has(type)} onChange={(event) => { const next = new Set(hidden); if (event.target.checked) next.delete(type); else next.add(type); setHidden(next); }} className="size-4" />
            <Shape type={type} /> {typeName(type)} <span className="text-muted">{some.length}</span>
          </label>
        ))}
      </fieldset>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <Suspense fallback={<p role="status" className="h-[28rem] border border-line bg-panel p-4 text-muted sm:h-[34rem]">Loading the graph…</p>}><Drawing graph={shown} chosen={chosen} onChoose={choose} /></Suspense>
        {node ? (
          <section aria-label="Selected" className="self-start border border-line bg-panel px-4 py-3">
            <p className="flex items-center gap-1.5 text-sm text-muted"><Shape type={node.indicator.type} /> {describeType(node.indicator)}</p>
            <h2 className="font-mono wrap-anywhere">{node.indicator.value}</h2>
            <p className="mt-1 text-sm text-muted">{linksHere} {linksHere === 1 ? "link" : "links"} here.{node.expanded ? " The sources were asked about it." : ""}</p>
            <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1"><PivotLink indicator={node.indicator} text="Open its results" /></p>
          </section>
        ) : null}
      </div>
      <LinkTable graph={shown} full={expanded.length >= MOST_EXPANDED} onExpand={expand} onOpen={setOpen} />
      {open ? <DetailDrawer finding={open.finding} value={open.finding.value} linksOpen={open.linksOpen} onClose={() => { setOpen(undefined); }} /> : null}
    </div>
  );
}

function describeFailure(result: UseQueryResult<LookupResponse> | undefined): string {
  const data = result?.data;
  if (!data) return result?.error?.message ?? "no answer.";
  if (!("findings" in data)) return data.message;
  return data.stale ? `${data.stale.message} Its answer from ${describeAge(data.retrievedAt)} is used.` : data.warnings.join(" ");
}

const PAGE = 100;

/** The same as the picture, in words: every link with what says so. */
function LinkTable({ graph, full, onExpand, onOpen }: { graph: Graph; full: boolean; onExpand: (indicator: Indicator) => void; onOpen: (reason: Reason) => void }) {
  const [filter, setFilter] = useState("");
  const [shown, setShown] = useState(PAGE);
  const words = filter.trim().toLowerCase();
  const matching = graph.edges.filter((edge) => !words || `${edge.from} ${relation(edge)} ${edge.to}`.toLowerCase().includes(words));
  return (
    <section aria-labelledby="links" className="mt-6">
      <h2 id="links" className="text-lg font-semibold">The same as a table</h2>
      {graph.edges.length === 0 ? <p className="mt-1 text-muted">No links yet.</p> : (
        <>
          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
            <label className="flex items-center gap-2">Filter links <input type="text" value={filter} onChange={(event) => { setFilter(event.target.value); }} maxLength={100} autoComplete="off" spellCheck={false} className="min-h-8 w-44 border border-muted bg-page px-2" /></label>
            <span aria-live="polite" className="text-muted">{words ? `${matching.length} of ${graph.edges.length} match` : ""}</span>
          </div>
          <div className="relative mt-2 overflow-x-auto border border-line bg-panel" role="region" tabIndex={0} aria-labelledby="links">
            <table className="w-full min-w-2xl text-left">
              <thead className="text-sm text-muted"><tr>{["From", "Link", "To", "Says so"].map((name) => <th key={name} scope="col" className="px-3 py-1.5 font-normal">{name}</th>)}<th scope="col" className="px-3 py-1.5"><span className="sr-only">Ask</span></th></tr></thead>
              <tbody>{matching.slice(0, shown).map((edge) => <LinkRow key={edge.key} edge={edge} graph={graph} full={full} onExpand={onExpand} onOpen={onOpen} />)}</tbody>
            </table>
          </div>
          {matching.length > shown ? <button type="button" onClick={() => { setShown(shown + PAGE); }} className="mt-2 min-h-9 border border-line bg-panel px-3 font-medium text-accent hover:bg-accent-soft">Show more ({matching.length - shown} left)</button> : null}
        </>
      )}
    </section>
  );
}

function LinkRow({ edge, graph, full, onExpand, onOpen }: { edge: GraphEdge; graph: Graph; full: boolean; onExpand: (indicator: Indicator) => void; onOpen: (reason: Reason) => void }) {
  const from = graph.nodes.get(edge.from);
  const to = graph.nodes.get(edge.to);
  if (!from || !to) return null;
  const bySource = Map.groupBy(edge.reasons, ({ sourceId }) => sourceId);
  return (
    <tr className="border-t border-line align-top">
      <td className="px-3 py-1.5 font-mono text-[0.875em] wrap-anywhere">{from.indicator.value}</td>
      <td className="px-3 py-1.5">{relation(edge)}</td>
      <td className="px-3 py-1.5 font-mono text-[0.875em]"><span className="inline-flex items-center gap-1.5 wrap-anywhere"><Shape type={to.indicator.type} /><span className="sr-only">{typeName(to.indicator.type)} </span><PivotLink indicator={to.indicator} /></span></td>
      <td className="px-3 py-1.5">
        <ul>{[...bySource.values()].map((reasons) => {
          const [first] = reasons;
          return first ? <li key={first.sourceId}><button type="button" aria-haspopup="dialog" onClick={() => { onOpen(first); }} className="min-h-6 text-left text-accent underline">{first.finding.sourceName}<span className="sr-only">: details of {first.finding.title} {to.indicator.value}</span></button>{reasons.length > 1 ? <span className="text-sm text-muted"> and {reasons.length - 1} more</span> : null}</li> : null;
        })}</ul>
      </td>
      <td className="px-3 py-1.5 text-right">{to.expanded ? <span className="text-sm text-muted">Asked</span> : <button type="button" disabled={full} onClick={() => { onExpand(to.indicator); }} className="min-h-6 text-sm text-accent underline disabled:text-muted">Expand<span className="sr-only"> {to.indicator.value}</span></button>}</td>
    </tr>
  );
}

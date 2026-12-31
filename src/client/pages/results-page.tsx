import { useQueries, useQuery } from "@tanstack/react-query";
import { Link, useLocation } from "react-router";
import { hostOf, type Indicator } from "../../shared/indicator";
import type { SourceInfo } from "../../shared/lookup";
import { ErrorNotice } from "../components/error-notice";
import { ExploitedCheck } from "../components/exploited-check";
import { SourcePanel } from "../components/source-panel";
import { findLink } from "../find/suggest";
import { describeType } from "../lib/indicator-names";
import { lookupQuery, sourcesQuery } from "../lib/queries";
import { readResultsHash, resultsLink } from "../lib/results-link";

export function ResultsPage() {
  const { hash } = useLocation();
  const target = readResultsHash(hash);
  if (!target.ok) {
    return (
      <>
        <title>Results | Darshan</title>
        <h1 className="text-2xl font-semibold">No search yet</h1>
        <p className="mt-2 max-w-prose">{hash.length > 1 ? target.message : "Enter something in the search box above."}</p>
      </>
    );
  }
  // The key gives each search fresh panels, so nothing from the last one can linger.
  return <Results key={`${target.indicator.type} ${target.indicator.value}`} indicator={target.indicator} />;
}

function Results({ indicator }: { indicator: Indicator }) {
  const sources = useQuery(sourcesQuery);
  const relevant = sources.data?.sources.filter((source) => source.configured && source.accepts.includes(indicator.type));
  const host = indicator.type === "url" ? hostOf(indicator.value) : null;

  return (
    <>
      {/* Not the search itself: titles end up in browser history and screen shares. */}
      <title>Results | Darshan</title>
      <div className="max-w-5xl">
        <p className="text-sm text-muted">{describeType(indicator)}</p>
        <h1 className="font-mono text-xl font-medium wrap-anywhere">{indicator.value}</h1>
        {relevant && relevant.length > 0 ? <Summary sources={relevant} indicator={indicator} /> : null}
        {host ? (
          <p className="mt-2">
            Look up its host:{" "}
            <Link to={resultsLink(host)} className="font-mono text-[0.875em] text-accent underline wrap-anywhere">
              {host.value}
            </Link>
          </p>
        ) : null}
        <div className="mt-5 space-y-4">
          {sources.error ? <ErrorNotice title="Sources could not be loaded" error={sources.error} onRetry={() => void sources.refetch()} /> : null}
          {sources.isPending ? <p role="status" className="text-muted">Loading sources…</p> : null}
          {indicator.type === "cve" ? <ExploitedCheck cve={indicator.value} /> : null}
          {relevant?.length === 0 && indicator.type !== "cve" ? (
            <p className="max-w-prose border border-line bg-panel px-4 py-3">
              No source in Darshan covers this kind of search yet, so nothing was asked. That says nothing about the target.{" "}
              {indicator.type === "org" ? <Link to={findLink(indicator.value)} className="text-accent underline">Search the live data instead</Link> : null}
            </p>
          ) : null}
          {relevant?.map((source) => <SourcePanel key={source.id} source={source} indicator={indicator} />)}
        </div>
      </div>
    </>
  );
}

function Summary({ sources, indicator }: { sources: SourceInfo[]; indicator: Indicator }) {
  // Reads the panels' own requests. It never starts one.
  const lookups = useQueries({ queries: sources.map((source) => ({ ...lookupQuery(source.id, indicator), enabled: false })) });
  const count = { found: 0, empty: 0, failed: 0, waiting: 0 };
  for (const { data, error, isFetching } of lookups) {
    if (isFetching || (!data && !error)) count.waiting++;
    else if (data?.status === "ok") count.found++;
    else if (data?.status === "empty") count.empty++;
    else count.failed++;
  }
  const parts = [
    count.found > 0 ? `${count.found} with findings` : "",
    count.empty > 0 ? `${count.empty} with nothing` : "",
    count.failed > 0 ? `${count.failed} did not answer` : "",
    count.waiting > 0 ? `${count.waiting} not finished` : "",
  ].filter(Boolean);
  return (
    <p className="mt-2 text-muted">
      {sources.length} {sources.length === 1 ? "source" : "sources"}: {parts.join(", ")}.
    </p>
  );
}

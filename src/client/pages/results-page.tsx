import { useQueries, useQuery } from "@tanstack/react-query";
import { Link, useLocation } from "react-router";
import { graphLink } from "../lib/commands";
import { WatchButton } from "../watchlist/watch-button";
import { hostOf, type Indicator } from "../../shared/indicator";
import { covers, type SourceInfo } from "../../shared/lookup";
import { SaveToCase } from "../cases/saver";
import { ErrorNotice } from "../components/error-notice";
import { ExploitedCheck } from "../components/exploited-check";
import { CopyButton, PivotLink, Trail } from "../components/pivot-link";
import { answered, SourcePanel } from "../components/source-panel";
import { findLink } from "../find/suggest";
import { describeType } from "../lib/indicator-names";
import { lookupQuery, sourcesQuery } from "../lib/queries";
import { readResultsHash } from "../lib/results-link";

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
  const relevant = sources.data?.sources.filter((source) => source.configured && covers(source, indicator));
  const host = indicator.type === "url" ? hostOf(indicator.value) : null;

  return (
    <>
      {/* Not the search itself: titles end up in browser history and screen shares. */}
      <title>Results | Darshan</title>
      <div className="max-w-5xl">
        <Trail current={indicator} />
        <p className="text-sm text-muted">{describeType(indicator)}</p>
        <h1 className="font-mono text-xl font-medium wrap-anywhere">{indicator.value}</h1>
        <div className="flex flex-wrap items-baseline gap-x-4 text-sm">
          <CopyButton text={indicator.value} label="this search" />
          <Link to={graphLink(indicator)} className="text-accent underline">Show as a graph</Link>
          <WatchButton indicator={indicator} />
        </div>
        {relevant && relevant.length > 0 ? <Summary sources={relevant} indicator={indicator} /> : null}
        {host ? (
          <p className="mt-2">
            Look up its host:{" "}
            <span className="font-mono text-[0.875em]"><PivotLink indicator={host} /></span>
          </p>
        ) : null}
        <SaveToCase sources={relevant ?? []} indicator={indicator}>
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
          {relevant?.map((source) => <SourcePanel key={source.id} source={source} indicator={indicator} main={relevant.find(({ id }) => id === source.fallbackFor)} />)}
        </div>
        </SaveToCase>
      </div>
    </>
  );
}

function Summary({ sources, indicator }: { sources: SourceInfo[]; indicator: Indicator }) {
  // Reads the panels' own requests. It never starts one.
  const lookups = useQueries({ queries: sources.map((source) => ({ ...lookupQuery(source.id, indicator), enabled: false })) });
  const count = { found: 0, empty: 0, failed: 0, waiting: 0, spare: 0 };
  lookups.forEach(({ data, error, isFetching }, index) => {
    const main = sources.findIndex(({ id }) => id === sources[index]?.fallbackFor);
    if (!data && !error && !isFetching && main !== -1 && answered(lookups[main]?.data)) count.spare++;
    else if (isFetching || (!data && !error)) count.waiting++;
    else if (data?.status === "ok") count.found++;
    else if (data?.status === "empty") count.empty++;
    else count.failed++;
  });
  const parts = [
    count.found > 0 ? `${count.found} with findings` : "",
    count.empty > 0 ? `${count.empty} with nothing` : "",
    count.failed > 0 ? `${count.failed} did not answer` : "",
    count.spare > 0 ? `${count.spare} not needed` : "",
    count.waiting > 0 ? `${count.waiting} not finished` : "",
  ].filter(Boolean);
  return (
    <p className="mt-2 text-muted">
      {sources.length} {sources.length === 1 ? "source" : "sources"}: {parts.join(", ")}.
    </p>
  );
}

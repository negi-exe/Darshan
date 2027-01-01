import { useQuery } from "@tanstack/react-query";
import { useId } from "react";
import type { HealthRow, SourceHealth } from "../../shared/health";
import { ErrorNotice } from "../components/error-notice";
import { StatusLabel } from "../components/status";
import { Time } from "../components/time";
import { healthQuery } from "../lib/queries";

type Source = SourceHealth["sources"][number];

export function SourcesPage() {
  const { data, error, isFetching, refetch } = useQuery(healthQuery);
  const check = () => void refetch();
  return (
    <div className="max-w-5xl">
      <title>Source health | Darshan</title>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="text-2xl font-semibold">Source health</h1>
        <button type="button" onClick={check} disabled={isFetching} className="min-h-9 border border-line bg-panel px-3 font-medium text-accent hover:bg-accent-soft disabled:cursor-default disabled:text-muted">{isFetching ? "Loading…" : "Refresh"}</button>
      </div>
      <p className="mt-1 max-w-prose text-muted">What happened the last times Darshan asked each source. Opening this page asks none of them. Answers from Darshan’s own cache are not counted.</p>
      {error ? <div className="mt-5"><ErrorNotice title="Source health could not be loaded" error={error} onRetry={check} /></div> : null}
      {!data && !error ? <p role="status" className="mt-5 text-muted">Loading source health…</p> : null}
      {data ? (
        <>
          <section aria-labelledby="lookups" className="mt-6">
            <h2 id="lookups" className="text-lg font-semibold">Lookups</h2>
            <ul className="mt-2 space-y-3">{data.sources.map((source) => <SourceCard key={source.id} source={source} />)}</ul>
          </section>
          <section aria-labelledby="feeds" className="mt-8">
            <h2 id="feeds" className="text-lg font-semibold">Map, monitor and alert feeds</h2>
            {data.feeds.length === 0 ? <p className="mt-2 text-muted">None has been asked yet.</p> : (
              <ul className="mt-2 border-b border-line bg-panel">
                {data.feeds.map((feed) => (
                  <li key={feed.id} className="grid gap-x-6 gap-y-0.5 border-t border-line px-4 py-2.5 sm:grid-cols-[14rem_9rem_minmax(0,1fr)]">
                    <span className="font-mono text-[0.875em] wrap-anywhere">{feed.id}</span>
                    <span><Status row={feed} /></span>
                    <span className="text-sm text-muted">{describeWeek(feed)} <LastTimes row={feed} /></span>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <p className="mt-3 text-sm text-muted">Loaded <Time iso={data.checkedAt} />. The last seven days, by UTC date.</p>
        </>
      ) : null}
    </div>
  );
}

function SourceCard({ source }: { source: Source }) {
  const heading = useId();
  const { key, quota } = source;
  return (
    <li aria-labelledby={heading} className="border border-line bg-panel px-4 py-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h3 id={heading} className="font-semibold">{source.name}</h3>
        {source.configured ? <Status row={source} /> : <StatusLabel tone="neutral">Needs a key</StatusLabel>}
      </div>
      {source.configured ? (
        <>
          <p className="mt-1">{describeWeek(source)} <LastTimes row={source} /></p>
          {source.waitUntil ? <p className="mt-1">Darshan waits until <Time iso={source.waitUntil} /> before it asks again.</p> : null}
          {(source.lastStatus === "unavailable" || source.lastStatus === "rate_limited") && source.lastMessage ? <p className="mt-1">Last problem: {source.lastMessage}</p> : null}
          {quota ? <p className="mt-1">Darshan used {quota.used} of {quota.most} {quota.days === 1 ? "today" : "in the last seven days"}.</p> : null}
        </>
      ) : null}
      <p className="mt-1 text-sm text-muted">Limit: {source.limit}</p>
      {key ? <Key secret={key} name={source.name} /> : null}
    </li>
  );
}

function Key({ secret: { name, required, added, url }, name: source }: { secret: NonNullable<Source["key"]>; name: string }) {
  if (added) return <p className="mt-1 text-sm text-muted">Its key is added.</p>;
  return (
    <p className="mt-1 max-w-prose text-sm">
      {required ? "This source is off until you add its free key." : "It works without a key. A free one gives you limits of your own."}{" "}
      <a href={url} target="_blank" rel="noopener noreferrer" className="text-accent underline">Get a key for {source}</a>, then run{" "}
      <code className="font-mono text-[0.95em] wrap-anywhere">npx wrangler secret put {name}</code> in Darshan’s folder.
    </p>
  );
}

function Status({ row }: { row: HealthRow }) {
  switch (row.lastStatus) {
    case "ok":
    case "empty":
      return <StatusLabel tone="good">Answering</StatusLabel>;
    case "rate_limited":
      return <StatusLabel tone="warn">Rate limited</StatusLabel>;
    case "unavailable":
      return <StatusLabel tone="bad">Did not answer</StatusLabel>;
    default:
      return <StatusLabel tone="neutral">Not asked yet</StatusLabel>;
  }
}

/** The share that failed, next to how many that was: one failure out of one is not a trend. */
export function describeWeek({ week: { requests, rateLimited, failures, averageMs } }: Pick<HealthRow, "week">): string {
  if (requests === 0) return "Not asked in the last seven days.";
  const bad = failures + rateLimited;
  const asked = `Asked ${requests.toLocaleString("en")} ${requests === 1 ? "time" : "times"} in seven days`;
  const share = (100 * bad) / requests;
  const problems = bad === 0 ? "none failed" : `${bad.toLocaleString("en")} failed (${share < 1 ? "under 1" : Math.round(share)}%)${rateLimited > 0 ? `, ${rateLimited.toLocaleString("en")} of them rate limited` : ""}`;
  return `${asked}, ${problems}. ${(averageMs / 1_000).toFixed(1)} seconds on average.`;
}

function LastTimes({ row: { lastSuccessAt, lastFailureAt } }: { row: HealthRow }) {
  return (
    <>
      {lastSuccessAt ? <>Last answer <Time iso={lastSuccessAt} />. </> : null}
      {lastFailureAt ? <>Last failure <Time iso={lastFailureAt} />.</> : null}
    </>
  );
}

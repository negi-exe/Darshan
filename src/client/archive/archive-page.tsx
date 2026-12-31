import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { KEEP_DAYS } from "../../shared/alerts";
import { sliceTime, type ArchiveRequest } from "../../shared/headlines";
import { recentSlices } from "../../shared/map";
import { ErrorNotice } from "../components/error-notice";
import { StatusLabel } from "../components/status";
import { Time } from "../components/time";
import { alertLink } from "../alerts/data";
import { ApiError } from "../lib/api";
import { headlinesQuery } from "../map/layers";
import { queryClient } from "../lib/queries";
import { archiveQuery, coverageQuery, fillGap, saveQuery } from "./data";

const DAY_MS = 86_400_000;
const day = (time: number) => new Date(time).toISOString().slice(0, 10);
const clock = (slice: string) => new Date(sliceTime(slice)).toISOString().slice(0, 16).replace("T", " ");
const quarters = (count: number, word = "") => `${count.toLocaleString()} ${word}quarter-${count === 1 ? "hour" : "hours"}`;
const field = "min-h-9 min-w-0 max-w-full border border-muted bg-page px-2";

function request(hash: string): ArchiveRequest {
  const values = new URLSearchParams(hash.slice(1));
  const date = (name: string, otherwise: string) => (/^\d{4}-\d\d-\d\d$/.test(values.get(name) ?? "") ? values.get(name) ?? otherwise : otherwise);
  return { text: (values.get("q") ?? "").trim().slice(0, 200), from: date("from", day(Date.now() - (KEEP_DAYS - 1) * DAY_MS)), to: date("to", day(Date.now())) };
}

export function ArchivePage() {
  const { hash } = useLocation();
  const navigate = useNavigate();
  const asked = request(hash);
  const { data, error, isFetching, refetch } = useQuery(archiveQuery(asked));
  return (
    <div className="max-w-4xl">
      <title>Headline archive | Darshan</title>
      <h1 className="text-2xl font-semibold">Headline archive</h1>
      <p className="mt-1 max-w-prose text-muted">English headlines about security, disasters and world affairs, picked by a word list from the world’s news as collected by the <a href="https://www.gdeltproject.org/" target="_blank" rel="noopener noreferrer" className="text-accent underline">GDELT Project</a>. Darshan saves the newest ones while it is open, and keeps them for {KEEP_DAYS} days.</p>
      <Coverage />
      <form
        key={hash}
        aria-label="Search the archive"
        className="mt-6 flex flex-wrap items-end gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          const values = new FormData(event.currentTarget);
          const next = new URLSearchParams();
          for (const name of ["q", "from", "to"]) { const value = values.get(name); if (typeof value === "string" && value) next.set(name, value); }
          void navigate(`/archive#${next.toString()}`);
        }}
      >
        <label className="flex min-w-0 flex-1 basis-60 flex-col gap-1 text-sm">Words in the headline<input name="q" type="text" defaultValue={asked.text} maxLength={200} autoComplete="off" className={field} /></label>
        <label className="flex flex-col gap-1 text-sm">From (UTC)<input name="from" type="date" defaultValue={asked.from} className={field} /></label>
        <label className="flex flex-col gap-1 text-sm">To (UTC)<input name="to" type="date" defaultValue={asked.to} className={field} /></label>
        <button type="submit" className="min-h-9 border border-accent bg-accent px-4 font-medium text-panel">Search archive</button>
      </form>
      <section aria-label="Archive results" className="mt-5">
        {error ? <ErrorNotice title="The archive is unavailable" error={error} onRetry={() => void refetch()} /> : null}
        {!data && !error ? <p role="status" className="text-muted">Searching…</p> : null}
        {data ? (
          <>
            <p role="status" className="text-sm text-muted">
              {isFetching ? "Updating… " : ""}
              {data.slices === 0 ? "Nothing is saved for these dates, so there is nothing to search." : `${data.results.length === 0 ? "No headline" : data.more ? `The newest ${data.results.length} headlines` : `${data.results.length} ${data.results.length === 1 ? "headline" : "headlines"}`} from ${quarters(data.slices, "saved ")}. News from other times is not here.`}
              {asked.text.length >= 3 ? <> <Link to={alertLink({ kind: "headline", subject: asked.text })} className="text-accent underline">Set an alert for these words</Link></> : null}
            </p>
            <ul className="mt-2 border-b border-line bg-panel empty:hidden">
              {data.results.map((row) => (
                <li key={`${row.slice} ${row.url}`} className="border-t border-line px-3 py-1.5">
                  <a href={row.url} target="_blank" rel="noopener noreferrer" className="inline-block min-h-6 wrap-anywhere hover:underline">{row.title}</a>
                  <div className="flex flex-wrap gap-x-4 text-xs/6 text-muted">
                    <span className="font-mono">{clock(row.slice)} UTC</span>
                    <span className="wrap-anywhere">{row.outlet || new URL(row.url).hostname}</span>
                    <details><summary className="min-h-6 w-fit cursor-pointer">Source</summary>
                      <p className="wrap-anywhere">GDELT Project, retrieved <Time iso={row.retrievedAt} />: {row.sourceUrl}</p>
                      <pre tabIndex={0} aria-label="Raw value" className="font-mono whitespace-pre-wrap wrap-anywhere">{JSON.stringify({ title: row.title, url: row.url, outlet: row.outlet, date: row.date }, null, 2)}</pre>
                    </details>
                  </div>
                </li>
              ))}
            </ul>
          </>
        ) : null}
      </section>
    </div>
  );
}

/** One square for each quarter-hour of the last day, and a way to fill the empty ones. */
function Coverage() {
  const { data, error, refetch, dataUpdatedAt } = useQuery(coverageQuery);
  const headlines = useQuery(headlinesQuery);
  const saving = useQuery(saveQuery(headlines.data?.items ?? []));
  const [work, setWork] = useState<{ done: number; of: number; missing: number; problem?: string; running: boolean }>();
  const stop = useRef<AbortController>(undefined);
  useEffect(() => () => { stop.current?.abort(); }, []);

  if (error) return <div className="mt-5"><ErrorNotice title="The archive is unavailable" error={error} onRetry={() => void refetch()} /></div>;
  if (!data) return null;
  const held = new Set(data.recent);
  // The two newest are not always published yet.
  const slices = recentSlices(dataUpdatedAt, 96).slice(2).reverse();
  const gaps = slices.filter((slice) => !held.has(slice)).reverse();

  const fill = async (chosen: string[]) => {
    const { signal } = (stop.current = new AbortController());
    let [done, missing] = [0, 0];
    setWork({ done, missing, of: chosen.length, running: true });
    let problem: string | undefined;
    for (const slice of chosen) {
      try {
        if ((await fillGap(slice, signal)) === "missing") missing++;
      } catch (failure) {
        if (!signal.aborted) problem = failure instanceof ApiError ? failure.message : "A list could not be read.";
        break;
      }
      done++;
      setWork({ done, missing, of: chosen.length, running: true });
    }
    setWork({ done, missing, of: chosen.length, running: false, ...(problem ? { problem } : {}) });
    void queryClient.invalidateQueries({ queryKey: coverageQuery.queryKey });
  };
  const choices = [{ name: "last 6 hours", some: gaps.filter((slice) => slices.indexOf(slice) >= slices.length - 24) }, { name: "last day", some: gaps }].filter(({ some }) => some.length > 0);
  return (
    <section aria-labelledby="coverage" className="frame mt-5 bg-panel px-4 py-3">
      <h2 id="coverage" className="font-semibold">What is saved</h2>
      <p className="text-sm text-muted">{data.oldest ? `${data.headlines.toLocaleString()} headlines from ${quarters(data.slices)}, the oldest from ${clock(data.oldest)} UTC.` : "Nothing yet."} Of the last day, {slices.length - gaps.length} of {slices.length} quarter-hours are saved.</p>
      <div aria-hidden="true" className="mt-2 grid max-w-xl grid-cols-24 gap-0.5">
        {slices.map((slice) => <span key={slice} title={`${clock(slice)} UTC, ${held.has(slice) ? "saved" : "not saved"}`} className={`h-3 border border-muted ${held.has(slice) ? "bg-accent" : ""}`} />)}
      </div>
      {saving.error ? <p className="mt-2 text-sm"><StatusLabel tone="bad">The newest headlines were not saved</StatusLabel> {saving.error instanceof ApiError ? saving.error.message : ""}</p> : null}
      {headlines.error ? <p className="mt-2 text-sm"><StatusLabel tone="bad">The newest headlines are unavailable</StatusLabel> {headlines.error instanceof ApiError ? headlines.error.message : ""}</p> : null}
      {choices.length > 0 && !work?.running ? (
        <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
          {choices.map(({ name, some }) => <button key={name} type="button" onClick={() => void fill(some)} className="min-h-8 border border-line px-2.5 text-accent">Fill the {name} (about {Math.max(1, Math.round(some.length * 0.7))} MB)</button>)}
          <span className="text-muted">Stay on this page while it runs.</span>
        </div>
      ) : null}
      {work ? (
        <p role="status" className="mt-2 text-sm">
          {work.running ? "Filling" : work.problem ? <StatusLabel tone="bad">Stopped</StatusLabel> : "Finished"}: {work.done} of {work.of}{work.missing > 0 ? `, of which GDELT published nothing for ${work.missing}` : ""}. {work.problem}
          {work.running ? <button type="button" onClick={() => { stop.current?.abort(); }} className="ml-3 min-h-6 text-accent underline">Stop</button> : null}
        </p>
      ) : null}
    </section>
  );
}

import { useMutation, useQuery } from "@tanstack/react-query";
import { useState, type ReactNode, type SubmitEvent } from "react";
import { Link } from "react-router";
import { KEEP_DAYS } from "../../shared/alerts";
import { detectIndicator } from "../../shared/indicator";
import { findInstrument } from "../../shared/markets";
import { CHECKS, checksFor, MOST_LINKS, MOST_WATCHED, type Change, type Check, type Facts, type WatchedItem } from "../../shared/watchlist";
import { ErrorNotice } from "../components/error-notice";
import { PivotLink } from "../components/pivot-link";
import { PriceChange } from "../components/price-change";
import { StatusLabel } from "../components/status";
import { describeAge, Time } from "../components/time";
import { useOwner } from "../guests/guests";
import { ApiError } from "../lib/api";
import { compareLink } from "../lib/commands";
import { quotesQuery } from "../lib/queries";
import { recent, type Link as Saved } from "../lib/saved";
import { changeText, price } from "../monitor/data";
import { checkItem, markChangesSeen, removeItem, useLinks, watchIndicator, watchlistQuery } from "./data";

const message = (error: unknown) => (error instanceof ApiError ? error.message : "Something went wrong. Try again.");

export function WatchlistPage() {
  const owner = useOwner();
  return (
    <div className="max-w-5xl">
      <title>Watchlist | Darshan</title>
      <h1 className="text-2xl font-semibold">Your watchlist</h1>
      {owner ? <Watched /> : null}
      <Pages owner={owner} />
      <Recent />
    </div>
  );
}

function Watched() {
  const { data, error, refetch } = useQuery(watchlistQuery);
  const seen = useMutation({ mutationFn: markChangesSeen });
  return (
    <>
      <p className="mt-1 max-w-prose text-muted">Domains are checked daily for new DNS records and certificates, and CVEs for use by attackers, also while Darshan is closed. Only public databases are asked, never the domain itself. No change does not mean safe.</p>
      <AddForm />
      {error ? <div className="mt-6"><ErrorNotice title={data ? "The watchlist stopped updating" : "The watchlist is unavailable"} error={error} onRetry={() => void refetch()} /></div> : null}
      {!data && !error ? <p role="status" className="mt-6 text-muted">Loading the watchlist…</p> : null}
      {data ? (
        <>
          <section aria-labelledby="changes" className="mt-8">
            <div className="flex flex-wrap items-baseline gap-x-4">
              <h2 id="changes" className="text-lg font-semibold">What changed</h2>
              {data.unseen > 0 ? <button type="button" disabled={seen.isPending} onClick={() => { seen.mutate(); }} className="min-h-6 text-sm text-accent underline">Mark {data.unseen} as read</button> : null}
            </div>
            {seen.error ? <p role="alert" className="mt-1 text-bad">{message(seen.error)}</p> : null}
            {data.changes.length === 0 ? <p className="mt-2 text-muted">{data.items.length === 0 ? "Nothing is watched yet." : "No change has been found since these were added."}</p> : (
              <ul className="mt-2 space-y-3">{data.changes.map((change) => <ChangeCard key={change.id} change={change} />)}</ul>
            )}
            <p className="mt-2 max-w-prose text-sm text-muted">The newest 50 are shown. Each is kept for {KEEP_DAYS} days. Large sites answer with different addresses each time, so an address counts as new only if it was not seen in the last 30 days.</p>
          </section>
          <section aria-labelledby="watched" className="mt-8">
            <h2 id="watched" className="text-lg font-semibold">Checked daily <span className="text-sm font-normal text-muted">({data.items.length} of {MOST_WATCHED})</span></h2>
            {data.items.length === 0 ? <p className="mt-2 text-muted">None yet. Add a domain or CVE above, or select “Watch for changes” on its results.</p> : <ul className="mt-2 border-b border-line bg-panel">{data.items.map((item) => <Item key={item.id} item={item} />)}</ul>}
          </section>
        </>
      ) : null}
    </>
  );
}

function AddForm() {
  const [text, setText] = useState("");
  const [problem, setProblem] = useState<string>();
  const add = useMutation({ mutationFn: watchIndicator });
  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    add.reset();
    const found = detectIndicator(text);
    const wrong = !found.ok ? found.message : checksFor(found.indicator.type).length === 0 ? "Only domains and CVEs can be checked for changes." : undefined;
    setProblem(wrong);
    if (found.ok && !wrong) add.mutate(found.indicator, { onSuccess: () => { setText(""); } });
  };
  const failed = problem ?? (add.error ? message(add.error) : undefined);
  return (
    <form aria-label="Watch something" onSubmit={submit} className="mt-4 flex flex-wrap items-end gap-3">
      <label className="block min-w-0 flex-1 basis-60 sm:max-w-sm"><span className="block text-sm text-muted">Domain or CVE</span>
        <input type="text" value={text} onChange={(event) => { setText(event.target.value); }} required maxLength={300} placeholder="debian.org" autoComplete="off" autoCapitalize="none" spellCheck={false} aria-invalid={failed !== undefined} aria-describedby={failed ? "add-problem" : undefined} className="min-h-9 w-full border border-muted bg-page px-2 font-mono" />
      </label>
      <button type="submit" disabled={add.isPending} className="min-h-9 border border-line bg-panel px-3 font-medium text-accent hover:bg-accent-soft disabled:text-muted">{add.isPending ? "Making the first check…" : "Watch for changes"}</button>
      {failed ? <p id="add-problem" role="alert" className="basis-full text-bad">{failed}</p> : null}
    </form>
  );
}

const list = (values: string[] | undefined) => (values && values.length > 0 ? <ul>{values.map((value, index) => <li key={index}>{value}</li>)}</ul> : <span className="font-sans text-muted">None</span>);

function ChangeCard({ change }: { change: Change }) {
  const { label, source, linksOpen } = CHECKS[change.kind];
  const labels = [...new Set([...Object.keys(change.before), ...Object.keys(change.after)])];
  return (
    <li className={`border bg-panel px-4 py-3 ${change.seen ? "border-line" : "border-accent"}`}>
      <h3 className="flex flex-wrap items-baseline gap-x-3">
        {change.seen ? null : <span className="bg-accent px-1 text-xs font-medium text-panel">New</span>}
        <span className="font-mono"><PivotLink indicator={change.indicator} /></span> <span>{label}</span>
      </h3>
      <p className="text-sm text-muted">Found <Time iso={change.detectedAt} /> ({describeAge(change.detectedAt)})</p>
      <div className="mt-2 overflow-x-auto" role="region" tabIndex={0} aria-label={`Before and after, ${change.indicator.value}, ${label}`}>
        <table className="w-full min-w-md text-left align-top">
          <thead className="text-sm text-muted"><tr><th scope="col" className="w-32 py-1 pr-4 font-normal">What</th><th scope="col" className="w-2/5 py-1 pr-4 font-normal">Before, <Time iso={change.beforeAt} /></th><th scope="col" className="py-1 font-normal">After</th></tr></thead>
          <tbody>
            {labels.map((name) => (
              <tr key={name} className="border-t border-line align-top">
                <th scope="row" className="py-1.5 pr-4 font-medium">{name}</th>
                <td className="py-1.5 pr-4 font-mono text-[0.875em] wrap-anywhere">{name in change.before ? list(change.before[name]) : null}</td>
                <td className="py-1.5 font-mono text-[0.875em] wrap-anywhere">{name in change.after ? list(change.after[name]) : null}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-1 text-sm text-muted wrap-anywhere">Source: {source}, {linksOpen ? <a href={change.sourceUrl} target="_blank" rel="noopener noreferrer" className="text-accent underline">{change.sourceUrl}</a> : <span className="font-mono">{change.sourceUrl}</span>}</p>
      <Raw value={change.raw} />
    </li>
  );
}

function Raw({ value }: { value: unknown }) {
  return (
    <details className="mt-1">
      <summary className="min-h-6 w-fit cursor-pointer text-sm text-accent hover:underline">Raw value</summary>
      <pre tabIndex={0} aria-label="Raw value" className="mt-1 max-h-60 overflow-auto border border-line bg-page p-2 font-mono text-xs whitespace-pre-wrap wrap-anywhere">{JSON.stringify(value, null, 2)}</pre>
    </details>
  );
}

function Item({ item }: { item: WatchedItem }) {
  const { value } = item.indicator;
  const check = useMutation({ mutationFn: () => checkItem(item.id, checksFor(item.indicator.type)) });
  const remove = useMutation({ mutationFn: () => removeItem(item.id) });
  const failed = check.error ?? remove.error;
  const action = "min-h-6 text-sm text-accent underline disabled:text-muted";
  return (
    <li className="border-t border-line px-4 py-3">
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
        <h3 className="min-w-0 flex-1 font-mono"><PivotLink indicator={item.indicator} /></h3>
        <button type="button" disabled={check.isPending} onClick={() => { check.mutate(); }} className={action}>{check.isPending ? "Checking…" : "Check now"}<span className="sr-only"> {value}</span></button>
        <button type="button" disabled={remove.isPending} onClick={() => { remove.mutate(); }} className={action}>Remove<span className="sr-only"> {value}</span></button>
      </div>
      {failed ? <p role="alert" className="text-bad">{message(failed)}</p> : null}
      {item.checks.map((one) => <CheckLine key={one.kind} check={one} />)}
    </li>
  );
}

function CheckLine({ check }: { check: Check }) {
  const { label, source } = CHECKS[check.kind];
  return (
    <div className="mt-1">
      <p>
        {label}:{" "}
        {check.problem ? <StatusLabel tone="warn">{check.facts ? "Last check incomplete" : "Could not be checked"}</StatusLabel> : !check.facts ? <StatusLabel tone="neutral">Waiting for the first check</StatusLabel> : check.reading ? <StatusLabel tone="neutral">Reading what already exists</StatusLabel> : <StatusLabel tone="neutral">Checked</StatusLabel>}{" "}
        {check.kind === "kev" && check.facts?.["In CISA’s list"]?.[0] === "Yes" ? <><StatusLabel tone="bad">Used by attackers</StatusLabel>{" "}</> : null}
        {check.retrievedAt ? <span className="text-sm text-muted">{describeAge(check.retrievedAt)}, {source}</span> : null}
      </p>
      {check.problem ? <p className="text-sm text-muted">{check.problem} {check.facts ? "What is known is from the last check that worked." : ""} This is not a change, and it will be tried again.</p> : null}
      {check.facts ? (
        <details>
          <summary className="min-h-6 w-fit cursor-pointer text-sm text-accent hover:underline">What is there now<span className="sr-only">: {label}</span></summary>
          <Now facts={check.facts} />
          {check.retrievedAt ? <p className="mt-1 text-sm text-muted wrap-anywhere">Retrieved <Time iso={check.retrievedAt} /> from <span className="font-mono">{check.sourceUrl}</span></p> : null}
        </details>
      ) : null}
    </div>
  );
}

function Now({ facts }: { facts: Facts }) {
  return <dl className="mt-1 space-y-1">{Object.entries(facts).map(([name, values]) => <div key={name} className="grid gap-x-4 sm:grid-cols-[11rem_minmax(0,1fr)]"><dt className="text-sm text-muted">{name}</dt><dd className="font-mono text-[0.875em] wrap-anywhere">{list(values)}</dd></div>)}</dl>;
}

function Pages({ owner }: { owner: boolean }) {
  const { links, toggle, ready } = useLinks();
  const quotes = useQuery(quotesQuery);
  const symbols = links.flatMap(({ to }) => (to.startsWith("/chart/") ? findInstrument(to.slice(7)) ?? [] : []));
  return (
    <section aria-labelledby="pages" className="mt-8">
      <h2 id="pages" className="text-lg font-semibold">Prices, countries and places {links.length > 0 ? <span className="text-sm font-normal text-muted">({links.length} of {MOST_LINKS})</span> : null}</h2>
      <p className="mt-1 max-w-prose text-muted">{owner ? "Links to pages you want at hand. They follow you to every device." : "Kept in this browser only. It does not follow you to another device, and clearing the browser’s data removes it."}</p>
      {toggle.error ? <p role="alert" className="mt-1 text-bad">{message(toggle.error)}</p> : null}
      {quotes.error ? <p className="mt-3 text-sm"><StatusLabel tone="bad">{quotes.data ? "Prices stopped updating" : "Prices are unavailable"}</StatusLabel></p> : null}
      {links.length > 0 ? (
        <>
          <ul className="mt-3 border-b border-line bg-panel">
            {links.map((link) => {
              const quote = link.to.startsWith("/chart/") ? quotes.data?.quotes.find(({ instrument }) => instrument.symbol === link.to.slice(7)) : undefined;
              const change = quote ? changeText(quote) : undefined;
              return (
                <Entry key={link.to} link={link} onRemove={() => { toggle.mutate(link); }}>
                  {quote && change ? <span className="font-mono text-sm"><span key={quote.last} className="changed">{price(quote.last)}</span> <PriceChange direction={change.direction}>{change.text}</PriceChange></span> : null}
                </Entry>
              );
            })}
          </ul>
          {symbols.length > 1 ? <p className="mt-3"><Link to={compareLink(symbols.slice(0, 5).map(({ symbol }) => symbol))} className="text-accent underline">Compare {symbols.length > 5 ? "the first five prices" : "these prices"}</Link></p> : null}
        </>
      ) : ready ? (
        <p className="mt-3 max-w-prose border border-line bg-panel px-4 py-3">Nothing here yet. Open a price chart, a country or a city’s weather and select “Add to watchlist”. Try <Link to="/chart/BTC" className="text-accent underline">BTC</Link>, <Link to="/country/JP" className="text-accent underline">Japan</Link> or <Link to="/weather" className="text-accent underline">the weather</Link>.</p>
      ) : null}
    </section>
  );
}

function Recent() {
  const before = recent.use();
  if (before.length === 0) return null;
  return (
    <section aria-labelledby="recent" className="mt-8">
      <div className="flex items-baseline gap-4"><h2 id="recent" className="font-semibold">Recent searches</h2><button type="button" onClick={() => { recent.write([]); }} className="min-h-6 text-sm text-accent underline">Clear them</button></div>
      <p className="mt-1 text-muted">Kept in this browser only.</p>
      <ul className="mt-2 border-b border-line bg-panel">{before.map((link) => <Entry key={link.to} link={link} />)}</ul>
    </section>
  );
}

function Entry({ link, onRemove, children }: { link: Saved; onRemove?: () => void; children?: ReactNode }) {
  return (
    <li className="flex flex-wrap items-center gap-x-4 border-t border-line px-3 py-1">
      <Link to={link.to} className="min-w-0 flex-1 text-accent wrap-anywhere hover:underline">{link.title}</Link>
      {children}
      {onRemove ? <button type="button" onClick={onRemove} className="min-h-8 px-2 text-sm text-muted underline">Remove<span className="sr-only"> {link.title}</span></button> : null}
    </li>
  );
}

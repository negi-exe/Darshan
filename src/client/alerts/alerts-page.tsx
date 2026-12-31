import { useMutation, useQuery } from "@tanstack/react-query";
import { useState, type SubmitEvent } from "react";
import { Link, useLocation } from "react-router";
import { CHECK_MINUTES, describeRule, KEEP_DAYS, MEASURES, MOST_ALERTS, newAlertSchema, SMALLEST_QUAKE, type AlertHit, type AlertRule } from "../../shared/alerts";
import { INSTRUMENTS } from "../../shared/markets";
import { CITIES } from "../../shared/weather";
import { ErrorNotice } from "../components/error-notice";
import { StatusLabel } from "../components/status";
import { describeAge, Time } from "../components/time";
import { ApiError } from "../lib/api";
import { addAlert, alertsQuery, deleteAlert, markSeen } from "./data";

const KINDS = { price: "A price", weather: "Weather", quake: "An earthquake", headline: "Words in a headline" } as const;
type Kind = keyof typeof KINDS;
const field = "min-h-9 min-w-0 max-w-full border border-muted bg-page px-2";
const message = (error: unknown) => (error instanceof ApiError ? error.message : "Something went wrong. Try again.");

export function AlertsPage() {
  const { data, error, refetch } = useQuery(alertsQuery);
  const { hash } = useLocation();
  const seen = useMutation({ mutationFn: markSeen });
  return (
    <div className="max-w-4xl">
      <title>Alerts | Darshan</title>
      <h1 className="text-2xl font-semibold">Alerts</h1>
      <p className="mt-1 max-w-prose text-muted">
        Prices and earthquakes are checked every {CHECK_MINUTES} minutes and forecasts every hour, even when Darshan is closed. Headlines are checked as they are saved, which needs Darshan open in a tab or the gaps filled in the <Link to="/archive" className="text-accent underline">archive</Link>. This is not a warning service: do not rely on it for safety. <a href="https://open-meteo.com/" target="_blank" rel="noopener noreferrer" className="text-accent underline">Weather data by Open-Meteo.com</a>.
      </p>
      {/* A new address, such as from a price chart, starts the form again. */}
      <NewAlertForm key={hash} hash={hash} />
      <Notifications />
      {error ? <div className="mt-6"><ErrorNotice title={data ? "Alerts stopped updating" : "Alerts are unavailable"} error={error} onRetry={() => void refetch()} /></div> : null}
      {!data && !error ? <p role="status" className="mt-6 text-muted">Loading alerts…</p> : null}
      {data ? (
        <>
          <section aria-labelledby="happened" className="mt-8">
            <div className="flex flex-wrap items-baseline gap-x-4">
              <h2 id="happened" className="text-lg font-semibold">What happened</h2>
              {data.unseen > 0 ? <button type="button" disabled={seen.isPending} onClick={() => { seen.mutate(); }} className="min-h-6 text-sm text-accent underline">Mark {data.unseen} as read</button> : null}
            </div>
            {seen.error ? <p role="alert" className="mt-1 text-bad">{message(seen.error)}</p> : null}
            {data.hits.length === 0 ? <p className="mt-2 text-muted">Nothing has set off an alert.</p> : (
              <ul className="mt-2 border-b border-line bg-panel">{data.hits.map((hit) => <Hit key={hit.id} hit={hit} />)}</ul>
            )}
            <p className="mt-2 text-sm text-muted">The newest 100 are shown. Each is kept for {KEEP_DAYS} days, or until you delete its alert.</p>
          </section>
          <section aria-labelledby="set" className="mt-8">
            <h2 id="set" className="text-lg font-semibold">Alerts you have set <span className="text-sm font-normal text-muted">({data.rules.length} of {MOST_ALERTS})</span></h2>
            {data.rules.length === 0 ? <p className="mt-2 text-muted">None yet. Set one above.</p> : <ul className="mt-2 border-b border-line bg-panel">{data.rules.map((rule) => <Rule key={rule.id} rule={rule} />)}</ul>}
          </section>
        </>
      ) : null}
    </div>
  );
}

function NewAlertForm({ hash }: { hash: string }) {
  const given = new URLSearchParams(hash.slice(1));
  const asked = given.get("kind");
  const [kind, setKind] = useState<Kind>(asked === "weather" || asked === "quake" || asked === "headline" ? asked : "price");
  const [problem, setProblem] = useState<string>();
  const add = useMutation({ mutationFn: addAlert });
  const spot = asked === "weather" ? { value: given.get("subject") ?? "", name: (given.get("label") ?? "").slice(0, 120) } : undefined;

  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const text = (name: string) => { const value = values.get(name); return typeof value === "string" ? value.trim() : ""; };
    const subject = text("subject");
    const threshold = text("threshold") === "" ? NaN : Number(text("threshold"));
    const label = spot && subject === spot.value ? spot.name : CITIES.find(({ lat, lon }) => `${lat},${lon}` === subject)?.name;
    const alert = newAlertSchema.safeParse({ kind, subject, label, measure: text("measure"), threshold });
    add.reset();
    if (!alert.success) {
      setProblem(kind === "headline" ? "Type a word of three letters or more." : kind === "quake" ? `Type a magnitude from ${SMALLEST_QUAKE} to 10.` : "Type a number for the alert.");
      return;
    }
    setProblem(undefined);
    add.mutate(alert.data, { onSuccess: () => { form.reset(); } });
  };

  const failed = problem ?? (add.error ? message(add.error) : undefined);
  return (
    <form onSubmit={submit} aria-label="New alert" className="frame mt-5 bg-panel px-4 py-3" noValidate>
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Tell me about">
          <select value={kind} onChange={(event) => { setKind(event.target.value as Kind); setProblem(undefined); add.reset(); }} className={field}>
            {Object.entries(KINDS).map(([value, name]) => <option key={value} value={value}>{name}</option>)}
          </select>
        </Field>
        {kind === "price" ? (
          <Field label="Price of">
            <select name="subject" defaultValue={given.get("subject") ?? "BTC"} className={field}>
              {INSTRUMENTS.map(({ symbol, name }) => <option key={symbol} value={symbol}>{symbol}, {name}</option>)}
            </select>
          </Field>
        ) : null}
        {kind === "weather" ? (
          <Field label="Place">
            <select name="subject" defaultValue={spot?.value} className={field}>
              {spot ? <option value={spot.value}>{spot.name}</option> : null}
              {CITIES.map(({ name, lat, lon }) => <option key={name} value={`${lat},${lon}`}>{name}</option>)}
            </select>
          </Field>
        ) : null}
        {kind === "price" || kind === "weather" ? (
          <Field label="When">
            <select key={kind} name="measure" className={field}>{Object.entries(MEASURES[kind]).map(([value, name]) => <option key={value} value={value}>{name}</option>)}</select>
          </Field>
        ) : null}
        {kind === "headline"
          ? <Field label="Words, in this order"><input name="subject" type="text" defaultValue={asked === "headline" ? (given.get("subject") ?? "") : ""} maxLength={80} autoComplete="off" className={field} /></Field>
          : <Field label={kind === "quake" ? `Magnitude, ${SMALLEST_QUAKE} or more` : "Number"}><input key={kind} name="threshold" type="number" step="any" inputMode="decimal" autoComplete="off" className={`${field} w-32`} /></Field>}
        <button type="submit" disabled={add.isPending} className="min-h-9 border border-accent bg-accent px-4 font-medium text-panel">{add.isPending ? "Checking…" : "Set alert"}</button>
      </div>
      {kind === "weather" && !spot ? <p className="mt-2 text-sm text-muted">For another place, open its forecast on the <Link to="/weather" className="text-accent underline">weather page</Link> and select “Set an alert”.</p> : null}
      <p role="alert" className="mt-2 text-bad empty:hidden">{failed}</p>
      <p role="status" className="mt-2 empty:hidden">{add.isSuccess ? "Alert set." : ""}</p>
    </form>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="flex min-w-0 flex-col gap-1 text-sm">{label}{children}</label>;
}

function Notifications() {
  const [state, setState] = useState(() => ("Notification" in window ? Notification.permission : "missing"));
  if (state === "missing") return null;
  if (state === "granted") return <p className="mt-3 text-sm text-muted">This browser also shows a notification while Darshan is open in a tab.</p>;
  if (state === "denied") return <p className="mt-3 text-sm text-muted">This browser blocks notifications from Darshan. You can allow them in its site settings.</p>;
  return (
    <p className="mt-3 text-sm">
      <button type="button" onClick={() => void Notification.requestPermission().then(setState)} className="min-h-8 border border-line px-2.5 text-accent">Show notifications too</button>{" "}
      <span className="text-muted">They appear while Darshan is open in a tab.</span>
    </p>
  );
}

function Hit({ hit }: { hit: AlertHit }) {
  const link = "text-accent underline";
  return (
    <li className="border-t border-line px-3 py-2">
      <p className="wrap-anywhere">{hit.seen ? null : <span className="mr-2 border border-accent px-1 text-xs font-medium text-accent">New</span>}{hit.title}</p>
      <div className="flex flex-wrap gap-x-4 text-xs/6 text-muted">
        <span>{hit.sourceName}, {describeAge(hit.retrievedAt)} (<Time iso={hit.retrievedAt} />)</span>
        {hit.link?.startsWith("/") ? <Link to={hit.link} className={link}>Open<span className="sr-only"> {hit.title}</span></Link> : hit.link && /^https?:/.test(hit.link) ? <a href={hit.link} target="_blank" rel="noopener noreferrer" className={link}>Read at the source<span className="sr-only">: {hit.title}</span></a> : null}
        <details><summary className="min-h-6 w-fit cursor-pointer">Raw value</summary>
          <p className="wrap-anywhere">{hit.sourceUrl}</p>
          <pre tabIndex={0} aria-label="Raw value" className="max-h-40 overflow-auto font-mono whitespace-pre-wrap wrap-anywhere">{JSON.stringify(hit.raw, null, 2)}</pre>
        </details>
      </div>
    </li>
  );
}

function Rule({ rule }: { rule: AlertRule }) {
  const remove = useMutation({ mutationFn: deleteAlert });
  const name = describeRule(rule);
  return (
    <li className="flex flex-wrap items-center gap-x-4 border-t border-line px-3 py-1.5">
      <div className="min-w-0 flex-1 basis-60">
        <p className="wrap-anywhere">{name}</p>
        <p className="text-sm text-muted">
          {rule.problem ? <><StatusLabel tone="bad">Last check failed</StatusLabel> {rule.problem} </> : null}
          {rule.checkedAt ? <>{rule.problem ? "It last worked" : "Checked"} {describeAge(rule.checkedAt)}{rule.checkedValue ? `: ${rule.checkedValue}` : ""}</> : rule.kind === "headline" ? "Waiting for the next headlines to be saved" : rule.problem ? "It has not worked yet." : "Not checked yet"}
        </p>
        {remove.error ? <p role="alert" className="text-bad">{message(remove.error)}</p> : null}
      </div>
      <button type="button" disabled={remove.isPending} onClick={() => { remove.mutate(rule.id); }} className="min-h-8 px-2 text-sm text-muted underline">Delete<span className="sr-only"> the alert: {name}</span></button>
    </li>
  );
}

import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Link, useParams } from "react-router";
import { itemEntry } from "../ai/explain";
import { Overview as AiOverview } from "../ai/overview";
import { ErrorNotice } from "../components/error-notice";
import { StatusLabel } from "../components/status";
import { describeAge, Time } from "../components/time";
import { Views } from "../components/views";
import { useLiveData } from "../find/live";
import { findMatches, type Found } from "../find/match";
import { findLink } from "../find/places";
import { ApiError } from "../lib/api";
import { countryLink, mapLink } from "../lib/commands";
import { placesQuery } from "../lib/queries";
import { Details } from "../map/details";
import { WARS } from "../map/wars";
import { Chart } from "../monitor/chart";
import { NotFoundPage } from "../pages/not-found-page";
import { spotLink } from "../weather/data";
import { ForecastView } from "../weather/forecast";
import { amount, countriesQuery, economyQuery, type Measure } from "./data";

const EACH = 6;

export function CountryPage() {
  const { code = "" } = useParams();
  const places = useQuery(placesQuery);
  const place = places.data?.find((candidate) => candidate.code === code.toUpperCase());
  if (places.error) return <ErrorNotice title="The list of countries could not be loaded" error={places.error} onRetry={() => void places.refetch()} />;
  if (!places.data) return <p role="status" className="px-4 py-4 text-muted">Loading…</p>;
  if (!place?.code) return <div className="px-4 py-6 md:px-8"><NotFoundPage /></div>;
  return <Overview key={place.code} code={place.code} name={place.name} at={place} />;
}

function Overview({ code, name, at }: { code: string; name: string; at: { lat: number; lon: number; zoom: number } }) {
  const facts = useQuery(countriesQuery);
  const country = facts.data?.countries.get(code);
  const war = WARS.find((candidate) => name === candidate.name || candidate.name.split(/ and | /).includes(name));
  const capital = country?.capital;
  return (
    <div>
      <title>{`${name} | Darshan`}</title>
      <div className="border-b border-line bg-panel px-4 py-3">
        <h1 className="text-xl font-semibold"><span className="font-mono text-accent">{code}</span> {name}</h1>
        <p className="mb-2 text-sm text-muted">{country ? [capital ? `Capital: ${capital.name}` : "", country.region, country.income].filter(Boolean).join(". ") : facts.error ? <StatusLabel tone="bad">Basic facts are unavailable</StatusLabel> : "Loading…"}</p>
        <Views subject={{ title: name, to: countryLink(code) }} views={[
          { code: "MAP", label: "On the map", to: mapLink(at) },
          ...(war ? [{ code: "WAR", label: "War map", to: `${mapLink(war.at)}&layers=control,heat,reports,conflicts` }] : []),
          { code: "CN", label: "Everything about it", to: findLink(name) },
          ...(capital ? [{ code: "WETR", label: "Full forecast", to: spotLink({ ...capital, name: `${capital.name}, ${name}` }) }] : []),
          { code: "ECST", label: "Other economies", to: "/panel/ECST" },
        ]} />
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-px lg:grid-cols-[repeat(2,minmax(0,1fr))]">
        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] content-start gap-px">
          <Economy code={code} />
          <section aria-labelledby="weather" className="bg-panel px-4 py-3">
            <h2 id="weather" className="mb-2 font-semibold">Weather{capital ? ` in ${capital.name}` : ""}</h2>
            {capital ? <ForecastView spot={capital} brief /> : facts.error ? <ErrorNotice title="The capital could not be loaded" error={facts.error} onRetry={() => void facts.refetch()} /> : facts.data ? <p>No capital is listed for {name}. Search for a city instead.</p> : <p className="text-muted">Loading…</p>}
          </section>
        </div>
        <Events name={name} code={code} />
      </div>
    </div>
  );
}

function Economy({ code }: { code: string }) {
  const { data, error, refetch } = useQuery(economyQuery(code));
  const [open, setOpen] = useState<string>("NY.GDP.MKTP.KD.ZG");
  const none = data?.measures.every(({ values }) => values.length === 0);
  const chosen = data?.measures.find(({ id, values }) => id === open && values.length > 1);
  return (
    <section aria-labelledby="economy" className="bg-panel px-4 py-3">
      <h2 id="economy" className="mb-1 font-semibold">Economy</h2>
      {error ? <ErrorNotice title="Economic figures are unavailable" error={error} onRetry={() => void refetch()} /> : null}
      {!data && !error ? <p role="status" className="text-muted">Loading figures…</p> : null}
      {none ? <p>The World Bank has no figures for this place in the last 15 years.</p> : data ? (
        <>
          <table className="w-full text-left text-sm">
            <caption className="sr-only">Newest figures. Select one to draw it.</caption>
            <thead className="text-xs text-muted"><tr><th scope="col" className="py-1 font-normal">Figure</th><th scope="col" className="py-1 text-right font-normal">Newest</th><th scope="col" className="py-1 pl-3 text-right font-normal">Year</th></tr></thead>
            <tbody>{data.measures.map((measure) => <MeasureRow key={measure.id} measure={measure} on={open === measure.id} onOpen={() => { setOpen(measure.id); }} />)}</tbody>
          </table>
          {chosen ? <div className="mt-3"><Chart points={chosen.values.map(({ year, value }) => ({ label: year, value }))} kind="line" height={120} name={chosen.name} format={(value) => amount(value, chosen.unit)} /></div> : null}
          <p className="mt-2 text-xs text-muted wrap-anywhere">Yearly figures, so the newest can be a year or two old. <a href={`https://data.worldbank.org/?locations=${code}`} target="_blank" rel="noopener noreferrer" className="underline">World Bank, World Development Indicators</a>, CC BY 4.0. Retrieved <Time iso={data.retrievedAt} />. <span className="font-mono wrap-anywhere">{data.sourceUrl}</span></p>
        </>
      ) : null}
    </section>
  );
}

function MeasureRow({ measure: { name, unit, values }, on, onOpen }: { measure: Measure; on: boolean; onOpen: () => void }) {
  const last = values.at(-1);
  return (
    <tr className={`border-t border-line ${on ? "bg-accent-soft" : ""}`}>
      <th scope="row" className="py-0.5 font-normal">{values.length > 1 ? <button type="button" aria-pressed={on} onClick={onOpen} className="min-h-6 text-left text-accent hover:underline">{name}</button> : name}</th>
      <td className="text-right font-mono whitespace-nowrap">{last ? amount(last.value, unit) : "No figure"}</td>
      <td className="pl-3 text-right font-mono text-muted">{last?.year ?? ""}</td>
    </tr>
  );
}

/** What the live sources say about the country, by kind. Matches by name, as the search does. */
function Events({ name, code }: { name: string; code: string }) {
  const economy = useQuery(economyQuery(code));
  const { all, waiting, failed } = useLiveData();
  const [open, setOpen] = useState<Found>();
  const kinds = useMemo(() => {
    const { items, partial } = findMatches(all, name);
    const groups = new Map<string, Found[]>();
    // Town by town control is a map, not a list.
    if (!partial) for (const found of items) if (found.layer !== "control") groups.set(found.label, [...(groups.get(found.label) ?? []), found]);
    return [...groups];
  }, [all, name]);
  return (
    <section aria-labelledby="events" className="bg-panel px-4 py-3">
      <h2 id="events" className="font-semibold">Happening now</h2>
      <div className="space-y-1 text-sm">
        {waiting.length > 0 ? <p role="status" className="text-muted">Still loading {waiting.length === 1 ? waiting[0] : `${waiting.length} sources`}…</p> : null}
        {failed.map(({ name: source, query }) => <p key={source}><StatusLabel tone="bad">{query.data ? "Update failed" : "Not included"}</StatusLabel> {source}. {query.error instanceof ApiError ? query.error.message : ""}</p>)}
      </div>
      <AiOverview
        ask={{
          key: `country ${code}`, kind: "overview", about: `What live sources say about ${name} now, and its newest yearly economic figures.`,
          entries: [
            ...kinds.flatMap(([label, found]) => found.slice(0, EACH).map(({ item }) => itemEntry(label, item))).slice(0, 45),
            ...(economy.data?.measures ?? []).flatMap(({ id, name: measure, unit, values }) => {
              const last = values.at(-1);
              return last && economy.data ? [{ id, title: `${measure}: ${amount(last.value, unit)} (${last.year})`, text: `Economy. ${measure}: ${amount(last.value, unit)} in ${last.year}${values.length > 1 ? `, and ${amount(values.at(-2)?.value ?? 0, unit)} in ${values.at(-2)?.year ?? ""}` : ""}`, sourceUrl: economy.data.sourceUrl, retrievedAt: economy.data.retrievedAt }] : [];
            }),
          ],
        }}
        waiting={waiting.length > 0 || economy.isPending} className="my-3"
      />
      {open ? <div className="my-3 border border-line"><Details key={`${open.label} ${open.item.id}`} item={open.item} label={open.label} canLookUp={false} mapLayer={open.layer} onClose={() => { setOpen(undefined); }} /></div> : null}
      {kinds.map(([label, found]) => (
        <div key={label} className="mt-3">
          <h3 className="text-sm font-medium text-muted">{label} ({found.length.toLocaleString("en")})</h3>
          <ul className="mt-1 border-b border-line">
            {found.slice(0, EACH).map((entry) => (
              <li key={entry.item.id} className="border-t border-line">
                <button type="button" onClick={() => { setOpen(entry); }} className="block w-full py-1 text-left text-sm/5 hover:bg-accent-soft"><span className="wrap-anywhere">{entry.item.title}</span>{entry.item.time === undefined ? null : <span className="block text-xs text-muted">{describeAge(new Date(entry.item.time).toISOString())}</span>}</button>
              </li>
            ))}
          </ul>
          {found.length > EACH ? <Link to={findLink(name)} className="text-sm text-accent underline">All {found.length.toLocaleString("en")}<span className="sr-only"> from {label}</span></Link> : null}
        </div>
      ))}
      {kinds.length === 0 && waiting.length === 0 ? <p className="mt-2">Nothing in the live sources names {name}. That does not mean nothing is happening.</p> : null}
      <p className="mt-3 text-xs text-muted">Items that name {name}. An event that gives only a town can be missing.</p>
    </section>
  );
}

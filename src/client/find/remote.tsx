import { queryOptions, useQuery } from "@tanstack/react-query";
import { useId } from "react";
import { Link } from "react-router";
import { z } from "zod";
import { detectIndicator } from "../../shared/indicator";
import { ErrorNotice } from "../components/error-notice";
import { SourcePanel } from "../components/source-panel";
import { StatusLabel } from "../components/status";
import { Time } from "../components/time";
import { apiSearch } from "../lib/api";
import { mapLink } from "../lib/commands";
import { sourcesQuery } from "../lib/queries";
import { checkRows, parseJson, readFeed, type FeedFile } from "../map/read";
import { webLink } from "../map/parse";
import { parseFoundPlaces, placeSpot, spotLink } from "../weather/data";
import type { Scope } from "./places";

interface Hit {
  id: string;
  title: string;
  detail: string;
  links: { to: string; label: string }[];
  /** At the source. */
  outside?: string | undefined;
  raw: unknown;
}
interface Hits {
  hits: Hit[];
  /** How many the source has, when it says. */
  total: number;
  skipped: number;
  sourceUrl: string;
  retrievedAt: string;
}

const cve = z.object({ cve: z.object({ id: z.string(), published: z.string(), descriptions: z.array(z.object({ lang: z.string(), value: z.string() })) }) });
export function parseCves(file: FeedFile): Hits {
  const { totalResults, vulnerabilities } = parseJson(file.text, z.object({ totalResults: z.number(), vulnerabilities: z.array(z.unknown()) }));
  const { rows, skipped } = checkRows(vulnerabilities, cve);
  // NVD answers oldest first.
  const newest = rows.map((row) => row.cve).sort((a, b) => b.published.localeCompare(a.published)).slice(0, 30);
  return {
    total: totalResults, skipped, sourceUrl: file.sourceUrl, retrievedAt: file.retrievedAt,
    hits: newest.map(({ id, published, descriptions }) => {
      const text = descriptions.find(({ lang }) => lang === "en")?.value ?? "No description";
      return { id, title: `${id}: ${text.length > 260 ? `${text.slice(0, 260)}…` : text}`, detail: `Published ${published.slice(0, 10)}`, links: [{ to: `/results#${id}`, label: "Look it up" }], outside: `https://nvd.nist.gov/vuln/detail/${id}`, raw: { id, published, description: text } };
    }),
  };
}

const rule = z.object({ title: z.string(), document_number: z.string(), publication_date: z.string(), html_url: z.string(), type: z.string() });
export function parseRules(file: FeedFile): Hits {
  // With no match, "results" is left out.
  const { count, results } = parseJson(file.text, z.object({ count: z.number(), results: z.array(z.unknown()).default([]) }));
  const { rows, skipped } = checkRows(results, rule);
  return { total: count, skipped, sourceUrl: file.sourceUrl, retrievedAt: file.retrievedAt, hits: rows.map((row) => ({ id: row.document_number, title: row.title, detail: `${row.type}, ${row.publication_date}`, links: [], outside: webLink(row.html_url), raw: row })) };
}

function parsePlaceHits(file: FeedFile): Hits {
  const { places, skipped, sourceUrl, retrievedAt } = parseFoundPlaces(file);
  return {
    total: places.length, skipped, sourceUrl, retrievedAt,
    hits: places.map((place) => ({
      id: String(place.id), title: placeSpot(place).name, detail: place.population ? `Population ${place.population.toLocaleString("en")}` : "", raw: place,
      links: [{ to: spotLink(placeSpot(place)), label: "Weather" }, { to: mapLink({ lat: place.latitude, lon: place.longitude, zoom: 8 }), label: "Map" }],
    })),
  };
}

type RemoteScope = Exclude<Scope, "all" | "companies">;
const REMOTE: Record<RemoteScope, { source: "places" | "cves" | "rules"; title: string; about: string; credit: { text: string; url: string }; parse: (file: FeedFile) => Hits; empty: string }> = {
  places: { source: "places", title: "Places", about: "Cities, towns and other named places.", credit: { text: "Open-Meteo, from GeoNames, CC BY 4.0", url: "https://open-meteo.com/en/docs/geocoding-api" }, parse: parsePlaceHits, empty: "No place has this name." },
  vulnerabilities: { source: "cves", title: "Vulnerabilities", about: "CVEs published in the last 120 days that have these words. This product uses the NVD API but is not endorsed or certified by the NVD.", credit: { text: "NVD", url: "https://nvd.nist.gov/" }, parse: parseCves, empty: "No CVE from the last 120 days has these words. Older ones can." },
  rules: { source: "rules", title: "US government notices", about: "Rules, sanctions, notices and orders, newest first. A match can be anywhere in the text.", credit: { text: "Federal Register", url: "https://www.federalregister.gov/" }, parse: parseRules, empty: "No notice has these words." },
};
const remoteQuery = (scope: RemoteScope, text: string) => queryOptions({
  queryKey: ["search", scope, text],
  queryFn: async ({ signal }) => REMOTE[scope].parse(await readFeed(await apiSearch(REMOTE[scope].source, text, signal))),
  staleTime: 5 * 60_000, retry: false,
});

export function RemoteResults({ scope, text }: { scope: RemoteScope; text: string }) {
  const { title, about, credit, empty } = REMOTE[scope];
  const { data, error, refetch } = useQuery(remoteQuery(scope, text));
  const id = useId();
  return (
    <section aria-labelledby={id} className="border border-line bg-panel">
      <header className="flex items-baseline justify-between gap-4 border-b border-line px-4 py-2">
        <h2 id={id} className="font-semibold">{title}</h2>
        <div role="status" className="text-sm">{error ? <StatusLabel tone="bad">Unavailable</StatusLabel> : !data ? <span className="text-muted">Searching…</span> : data.hits.length === 0 ? <StatusLabel tone="neutral">Nothing found</StatusLabel> : `${data.hits.length}${data.total > data.hits.length ? ` of ${data.total.toLocaleString("en")}` : ""}`}</div>
      </header>
      {error ? <ErrorNotice title={`${title} could not be searched`} error={error} onRetry={() => void refetch()} /> : null}
      {data?.hits.length === 0 ? <p className="px-4 py-2">{empty}</p> : null}
      {data && data.skipped > 0 ? <p className="px-4 py-2 text-sm"><StatusLabel tone="warn">Incomplete</StatusLabel> {data.skipped} could not be read.</p> : null}
      <ul className="max-h-96 overflow-y-auto">
        {data?.hits.map((hit) => (
          <li key={hit.id} className="border-b border-line px-4 py-1.5 text-sm/5">
            <p className="wrap-anywhere">{hit.title}</p>
            <div className="flex flex-wrap gap-x-4 text-xs/6 text-muted">
              {hit.detail ? <span>{hit.detail}</span> : null}
              {hit.links.map(({ to, label }) => <Link key={to} to={to} className="min-h-6 text-accent underline">{label}<span className="sr-only"> for {hit.title.slice(0, 60)}</span></Link>)}
              {hit.outside ? <a href={hit.outside} target="_blank" rel="noopener noreferrer" className="min-h-6 text-accent underline">Read at the source</a> : null}
              <details><summary className="min-h-6 w-fit cursor-pointer">Raw value</summary><pre tabIndex={0} aria-label="Raw value" className="max-h-40 overflow-auto font-mono whitespace-pre-wrap wrap-anywhere">{JSON.stringify(hit.raw, null, 2)}</pre></details>
            </div>
          </li>
        ))}
      </ul>
      <p className="px-4 py-2 text-xs text-muted">{about} <a href={credit.url} target="_blank" rel="noopener noreferrer" className="underline">{credit.text}</a>{data ? <>. Retrieved <Time iso={data.retrievedAt} />. <span className="font-mono wrap-anywhere">{data.sourceUrl}</span></> : null}</p>
    </section>
  );
}

/** Companies go through the same path as a lookup, which also keeps the answer. */
export function CompanyResults({ text }: { text: string }) {
  const sources = useQuery(sourcesQuery);
  const detected = detectIndicator(text);
  const source = sources.data?.sources.find(({ accepts }) => accepts.includes("org"));
  if (sources.error) return <ErrorNotice title="Companies could not be searched" error={sources.error} onRetry={() => void sources.refetch()} />;
  if (!detected.ok || detected.indicator.type !== "org") return <p className="border border-line bg-panel px-4 py-2 text-sm">Companies: this does not look like a company name, so nothing was asked.</p>;
  return source ? <SourcePanel source={source} indicator={detected.indicator} /> : null;
}

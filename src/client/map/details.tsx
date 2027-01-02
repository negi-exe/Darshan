import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { detectIndicator } from "../../shared/indicator";
import { describeAge, Time } from "../components/time";
import { resultsLink } from "../lib/results-link";
import type { LayerId } from "./layers";
import type { MapItem } from "./parse";

interface Props {
  item: MapItem;
  label: string;
  /** Whether the link is to a news site, whose domain is worth looking up. */
  canLookUp: boolean;
  /** Adds a link to the item on the map. Leave out when already there. */
  mapLayer?: LayerId | undefined;
  onClose: () => void;
}
export function Details({ item, label, canLookUp, mapLayer, onClose }: Props) {
  const host = item.link && canLookUp ? detectIndicator(new URL(item.link).hostname) : null;
  const heading = useRef<HTMLHeadingElement>(null);
  // Brings the details into view, and gives the place in the list back afterwards.
  useEffect(() => {
    const before = document.activeElement;
    heading.current?.focus();
    return () => {
      if (document.activeElement === document.body && before instanceof HTMLElement) before.focus();
    };
  }, []);
  return (
    <section aria-label="Details" className="border-b border-line">
      <div className="flex items-start justify-between gap-3 px-4 pt-3">
        <p className="text-sm text-muted">{label}</p>
        <button type="button" onClick={onClose} className="min-h-8 border border-line px-2 text-sm text-accent hover:bg-accent-soft">Close</button>
      </div>
      <div className="px-4 pb-4">
        <h2 ref={heading} tabIndex={-1} className="scroll-mt-14 text-lg/6 font-semibold wrap-anywhere">{item.title}</h2>
        {item.images?.map((src) => <CameraPicture key={src} src={src} title={item.title} />)}
        <dl className="mt-3 space-y-1.5 text-sm">
          {item.time === undefined ? null : <Fact label="Time">{<Time iso={new Date(item.time).toISOString()} />} ({describeAge(new Date(item.time).toISOString())})</Fact>}
          {item.facts.map(([label, value]) => <Fact key={label} label={label}>{value}</Fact>)}
          {item.at ? <Fact label="Position"><span className="font-mono">{item.at.lat.toFixed(4)}, {item.at.lon.toFixed(4)}</span></Fact> : null}
        </dl>
        <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1">
          {item.link ? <a href={item.link} target="_blank" rel="noopener noreferrer" className="text-accent underline">Read at the source</a> : null}
          {item.at && mapLayer ? <Link to={`/map#lat=${item.at.lat.toFixed(3)}&lon=${item.at.lon.toFixed(3)}&zoom=5.00&layers=${mapLayer}`} className="text-accent underline">Show on the map</Link> : null}
          {host?.ok ? <Link to={resultsLink(host.indicator)} className="text-accent underline">Look up {host.indicator.value}</Link> : null}
        </p>
        <details className="mt-3 text-sm">
          <summary className="w-fit cursor-pointer text-accent hover:underline">Where this came from</summary>
          <p className="mt-1 wrap-anywhere">
            {item.sourceName}, retrieved <Time iso={item.retrievedAt} />
            <br />
            <span className="font-mono text-xs">{item.sourceUrl}</span>
          </p>
          <pre tabIndex={0} aria-label="Raw value" className="mt-1.5 max-h-60 overflow-auto border border-line bg-page p-2 font-mono text-xs">{JSON.stringify(item.raw, null, 2)}</pre>
        </details>
      </div>
    </section>
  );
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[8.5rem_minmax(0,1fr)] gap-x-3">
      <dt className="text-muted">{label}</dt>
      <dd className="wrap-anywhere">{children}</dd>
    </div>
  );
}

function CameraPicture({ src, title }: { src: string; title: string }) {
  const [failed, setFailed] = useState(false);
  return failed ? (
    <p className="mt-2 border border-line bg-page px-3 py-2 text-sm text-muted">This camera’s picture is not available right now.</p>
  ) : (
    <img src={src} alt={title} loading="lazy" onError={() => { setFailed(true); }} className="mt-2 w-full border border-line" />
  );
}

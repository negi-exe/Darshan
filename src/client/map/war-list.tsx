import { ErrorNotice } from "../components/error-notice";
import { StatusLabel } from "../components/status";
import type { LayerQuery } from "./map-page";
import { sideColor, type WarState } from "./wars";

const OLD_DAYS = 90;
const daysSince = (iso: string) => Math.floor((Date.now() - Date.parse(iso)) / 86_400_000);

/** Every war with a map, as text. The bar shows how many of the listed towns each side holds. */
export function WarList({ wars, on, query, onTurnOn, onGo }: { wars: readonly WarState[]; on: boolean; query: LayerQuery | undefined; onTurnOn: () => void; onGo: (id: string) => void }) {
  if (!on) {
    return (
      <div className="px-4 py-3">
        <p>The layer “Who holds each town” is off.</p>
        <button type="button" onClick={onTurnOn} className="mt-2 min-h-9 border border-line px-3 font-medium text-accent hover:bg-accent-soft">Turn it on</button>
      </div>
    );
  }
  return (
    <>
      {query?.error ? <div className="px-4 py-3"><ErrorNotice title="Who holds each town is unavailable" error={query.error} onRetry={() => void query.refetch()} /></div> : null}
      {wars.length === 0 && !query?.error ? <p role="status" className="px-4 py-3 text-muted">Loading war maps…</p> : null}
      {wars.length > 0 ? <p className="px-4 py-2 text-sm text-muted">Bars count the towns on Wikipedia’s maps, not land or people. Large towns and villages count the same.</p> : null}
      <ul>
        {wars.map(({ war, counts, contested, edited }) => {
          const total = counts.reduce((sum, { towns }) => sum + towns, contested);
          const age = daysSince(edited);
          return (
            <li key={war.id} className="border-t border-line px-4 py-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-semibold">{war.name}</h2>
                <button type="button" onClick={() => { onGo(war.id); }} className="min-h-8 border border-line px-2.5 text-sm font-medium text-accent hover:bg-accent-soft">Show<span className="sr-only"> {war.name} on the map</span></button>
              </div>
              <svg aria-hidden="true" viewBox="0 0 100 6" preserveAspectRatio="none" className="mt-2 h-2 w-full">
                {counts.map(({ side, towns }, index) => {
                  const before = counts.slice(0, index).reduce((sum, count) => sum + count.towns, 0);
                  return <rect key={side.name} x={(before / total) * 100} width={Math.max(0.4, (towns / total) * 100 - 0.4)} height="6" fill={sideColor(side)} />;
                })}
              </svg>
              <ul className="mt-2 space-y-0.5 text-sm">
                {counts.slice(0, 6).map(({ side, towns }) => (
                  <li key={side.name} className="flex items-baseline gap-2">
                    <svg aria-hidden="true" viewBox="0 0 10 10" className="size-2.5 shrink-0"><circle cx="5" cy="5" r="4.2" fill={sideColor(side)} stroke="var(--ink)" strokeWidth="0.8" /></svg>
                    <span className="min-w-0 flex-1">{side.name}</span><span className="text-muted tabular-nums">{towns.toLocaleString("en")}</span>
                  </li>
                ))}
                {counts.length > 6 ? <li className="text-muted">And {counts.length - 6} smaller {counts.length === 7 ? "side" : "sides"}</li> : null}
                {contested > 0 ? <li>{contested} contested</li> : null}
              </ul>
              <p className="mt-1 text-xs text-muted">{age > OLD_DAYS ? <><StatusLabel tone="warn">Old</StatusLabel> </> : null}Map last edited {edited.slice(0, 10)}</p>
            </li>
          );
        })}
      </ul>
      {wars.length > 0 ? <p className="border-t border-line px-4 py-3 text-xs text-muted">Not every war has such a map. Eastern Congo, for example, is missing here. Its fighting still shows under “Reported fighting” and “Recorded conflict”.</p> : null}
    </>
  );
}

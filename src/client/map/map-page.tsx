import { keepPreviousData, useQueries, useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useLocation } from "react-router";
import { StatusLabel } from "../components/status";
import { describeAge } from "../components/time";
import { ApiError } from "../lib/api";
import { useOwner } from "../guests/guests";
import { Briefing, chooseItems } from "./briefing";
import { Details } from "./details";
import { headlinesQuery, inRange, LAYER_IDS, layerOf, layerQuery, RANGES, type LayerId, type Range } from "./layers";
import type { MapItem } from "./parse";
import { OverlayPanel, type OverlayPicture } from "./overlay";
import { BACKGROUNDS, OVERLAYS, readView, REGIONS, writeView, type Background, type Overlay, type View } from "./view";
import { WarList } from "./war-list";
import { WARS, type WarState } from "./wars";
import { WorldMap, type Bounds, type Selection } from "./world-map";

const LIST_LENGTH = 100;
const TABS = { events: "Events", wars: "Wars", news: "News", briefing: "AI briefing" } as const;
type Tab = keyof typeof TABS;
const NO_ITEMS: MapItem[] = [];
const NO_WARS: WarState[] = [];
const CONTROL = LAYER_IDS.indexOf("control");

function subscribeToTheme(notify: () => void) {
  const observer = new MutationObserver(notify);
  observer.observe(document.documentElement, { attributeFilter: ["data-theme"] });
  return () => { observer.disconnect(); };
}
const interval = (minutes: number) => (minutes === 1 ? "minute" : minutes < 60 ? `${minutes} minutes` : minutes === 60 ? "hour" : `${minutes / 60} hours`);
const isDark = () => document.documentElement.dataset.theme === "dark";

const message = (error: Error) => (error instanceof ApiError ? error.message : "It could not be read.");
const within = ({ lat, lon }: { lat: number; lon: number }, [west, south, east, north]: Bounds) =>
  lat >= south && lat <= north && [lon - 360, lon, lon + 360].some((x) => x >= west && x <= east);

export default function MapPage() {
  const [start] = useState(() => readView(window.location.hash));
  const [layers, setLayers] = useState(start.layers);
  const [range, setRange] = useState(start.range);
  const [background, setBackground] = useState(start.background);
  const [overlay, setOverlay] = useState(start.overlay);
  const [picture, setPicture] = useState<OverlayPicture>();
  const [broken, setBroken] = useState(false);
  const [showNight, setShowNight] = useState(true);
  const [position, setPosition] = useState<Pick<View, "lat" | "lon" | "zoom">>(start);
  const [bounds, setBounds] = useState<Bounds>();
  const [target, setTarget] = useState<Pick<View, "lat" | "lon" | "zoom">>();
  const [selected, setSelected] = useState<Selection>();
  const [tab, setTab] = useState<Tab>("events");
  const [inView, setInView] = useState(false);
  const dark = useSyncExternalStore(subscribeToTheme, isDark);

  // A link or a command while the map is open moves it. What the link leaves out stays as it is.
  const { key } = useLocation();
  const [followed, setFollowed] = useState(key);
  if (key !== followed) {
    setFollowed(key);
    const asked = new URLSearchParams(window.location.hash.slice(1));
    const view = readView(window.location.hash);
    if (asked.has("lat")) setTarget({ lat: view.lat, lon: view.lon, zoom: view.zoom });
    if (asked.has("layers")) setLayers(view.layers);
    if (asked.has("range")) setRange(view.range);
    if (asked.has("background")) setBackground(view.background);
    if (asked.has("overlay")) setOverlay(view.overlay);
  }
  useEffect(() => {
    window.history.replaceState(window.history.state, "", writeView({ ...position, range, layers, background, overlay }));
  }, [key, position, range, layers, background, overlay]);

  const queries = useQueries({ queries: LAYER_IDS.map((id) => ({ ...layerQuery(id, range), enabled: layers.includes(id), placeholderData: keepPreviousData })) });
  const owner = useOwner();
  const headlines = useQuery({ ...headlinesQuery, enabled: tab === "news" || tab === "briefing" });
  const wars = (layers.includes("control") && queries[CONTROL]?.data?.wars) || NO_WARS;

  const updated = queries.map((query) => query.dataUpdatedAt).join();
  // The time of the newest answer, so the list changes when data arrives and not on every render.
  const now = Math.max(headlines.dataUpdatedAt, ...queries.map((query) => query.dataUpdatedAt));
  const shown = useMemo(() => {
    return Object.fromEntries(LAYER_IDS.map((id, index) => [id, layers.includes(id) ? inRange(id, queries[index]?.data?.items ?? NO_ITEMS, range, now) : NO_ITEMS])) as Record<LayerId, MapItem[]>;
    // "updated" stands for the query results, which are a new array on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [updated, now, layers, range]);

  const events = useMemo(
    () =>
      LAYER_IDS.filter((id) => layerOf(id).group === "Events")
        .flatMap((layer) => shown[layer].map((item): Selection => ({ layer, item })))
        .filter(({ item }) => !inView || !bounds || !item.at || within(item.at, bounds))
        .sort((a, b) => (b.item.time ?? 0) - (a.item.time ?? 0)),
    [shown, inView, bounds],
  );
  const fresh = useMemo(() => new Set(LAYER_IDS.flatMap((id, index) => [...(queries[index]?.data?.fresh ?? [])].map((item) => `${id} ${item}`))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [updated]);
  const choices = useMemo(() => chooseItems(shown, headlines.data?.items ?? NO_ITEMS, now), [shown, headlines.data, now]);

  const onMove = useCallback((next: Pick<View, "lat" | "lon" | "zoom">, nextBounds: Bounds) => {
    setPosition(next);
    setBounds(nextBounds);
  }, []);
  const onSelect = useCallback((layer: LayerId, id: string) => {
    const item = shown[layer].find((candidate) => candidate.id === id);
    if (item) setSelected({ layer, item });
  }, [shown]);
  const goToWar = useCallback((id: string) => {
    const war = WARS.find((candidate) => candidate.id === id);
    if (war) setTarget({ ...war.at });
    setTab("wars");
  }, []);
  const open = (selection: Selection) => {
    setSelected(selection);
    if (selection.item.at) setTarget({ ...selection.item.at, zoom: Math.max(position.zoom, 4) });
  };

  const toggle = (id: LayerId) => {
    const next = layers.includes(id) ? layers.filter((layer) => layer !== id) : LAYER_IDS.filter((layer) => layer === id || layers.includes(layer));
    setLayers(next);
    if (selected?.layer === id) setSelected(undefined);
  };

  return (
    <div className="flex flex-col lg:h-full">
      <title>Map | Darshan</title>
      <h1 className="sr-only">World map</h1>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line bg-panel px-3 py-1.5">
        <fieldset className="flex flex-wrap items-center gap-1">
          <legend className="sr-only">Time range</legend>
          {(Object.keys(RANGES) as Range[]).map((id) => (
            <Choice key={id} pressed={range === id} onClick={() => { setRange(id); }}>{RANGES[id]}</Choice>
          ))}
        </fieldset>
        <label className="flex items-center gap-2 text-sm text-muted">
          Go to
          <select
            value=""
            onChange={(event) => {
              const region = REGIONS[event.target.value];
              if (region) setTarget({ ...region });
            }}
            className="min-h-8 border border-line bg-panel px-1.5 text-ink"
          >
            <option value="" disabled>Region</option>
            {Object.keys(REGIONS).map((name) => <option key={name}>{name}</option>)}
          </select>
        </label>
        <label className="flex items-center gap-2 text-sm text-muted">
          Background
          <select value={background} onChange={(event) => { setBackground(event.target.value as Background); }} className="min-h-8 border border-line bg-panel px-1.5 text-ink">
            {(Object.keys(BACKGROUNDS) as Background[]).map((id) => <option key={id} value={id}>{BACKGROUNDS[id]}</option>)}
          </select>
        </label>
        <label className="flex items-center gap-2 text-sm text-muted">
          Weather
          <select value={overlay} onChange={(event) => { setOverlay(event.target.value as Overlay); }} className="min-h-8 border border-line bg-panel px-1.5 text-ink">
            {(Object.keys(OVERLAYS) as Overlay[]).map((id) => <option key={id} value={id}>{OVERLAYS[id]}</option>)}
          </select>
        </label>
        <label className="flex min-h-8 items-center gap-2 text-sm">
          <input type="checkbox" checked={showNight && overlay !== "temperature"} disabled={overlay === "temperature"} onChange={(event) => { setShowNight(event.target.checked); }} className="size-4 accent-accent" />
          Shade where it is night{overlay === "temperature" ? " (off with temperature, so the colors match the scale)" : ""}
        </label>
      </div>

      <div className="grid min-h-0 flex-1 lg:grid-cols-[14.5rem_minmax(0,1fr)_20rem]">
        <section aria-label="Layers" className="order-3 min-h-0 overflow-y-auto border-line bg-panel max-lg:border-t lg:order-1 lg:border-r">
          {(["War zones", "Events", "Movement", "Places"] as const).map((group) => (
            <fieldset key={group} className="border-b border-line px-3 py-2">
              <legend className="float-left w-full pb-1 text-sm font-semibold">{group}</legend>
              <div className="clear-both">
                {LAYER_IDS.filter((id) => layerOf(id).group === group).map((id) => (
                  <LayerRow key={id} id={id} on={layers.includes(id)} count={shown[id].length} query={queries[LAYER_IDS.indexOf(id)]} onToggle={() => { toggle(id); }} />
                ))}
              </div>
            </fieldset>
          ))}
          <p className="px-3 py-2 text-xs text-muted">Colors only tell layers apart. A larger dot means the source rated it more serious.</p>
          <section aria-label="About these layers" className="border-t border-line px-3 py-2 text-xs text-muted">
            <h2 className="font-semibold text-ink">About these layers</h2>
            <dl className="mt-1 space-y-1.5">
              {layers.map((id) => (
                <div key={id}>
                  <dt className="font-medium text-ink">{layerOf(id).label}</dt>
                  <dd>{layerOf(id).about}{layerOf(id).refreshMinutes ? ` Checked every ${interval(layerOf(id).refreshMinutes)}.` : ""} <a href={layerOf(id).credit.url} target="_blank" rel="noopener noreferrer" className="underline">{layerOf(id).credit.text}</a></dd>
                </div>
              ))}
            </dl>
          </section>
        </section>

        <div className="relative order-1 h-[55dvh] min-h-0 lg:order-2 lg:h-auto">
          <WorldMap start={start} dark={dark} background={background} overlay={overlay === "none" ? undefined : picture} onOverlay={setBroken} showNight={showNight && overlay !== "temperature"} wars={wars} onWar={goToWar} shown={shown} selected={selected} target={target} onMove={onMove} onSelect={onSelect} />
          {overlay === "none" ? null : <OverlayPanel key={overlay} overlay={overlay} broken={broken} onPicture={setPicture} />}
        </div>

        <aside aria-label="Reports" className="order-2 min-h-0 overflow-y-auto border-line bg-panel max-lg:border-t lg:order-3 lg:border-l">
          {selected ? <Details key={`${selected.layer} ${selected.item.id}`} item={selected.item} label={selected.layer === "headlines" ? "News headline" : layerOf(selected.layer).label} canLookUp={selected.layer === "reports" || selected.layer === "headlines"} onClose={() => { setSelected(undefined); }} /> : null}
          <div role="group" aria-label="Show" className="sticky top-0 z-1 flex gap-1 border-b border-line bg-panel px-3 py-2">
            {(Object.keys(TABS) as Tab[]).filter((id) => owner || id !== "briefing").map((id) => <Choice key={id} pressed={tab === id} onClick={() => { setTab(id); }}>{TABS[id]}</Choice>)}
          </div>
          {tab === "events" ? (
            <>
              <label className="flex items-center gap-2 px-4 py-2 text-sm">
                <input type="checkbox" checked={inView} onChange={(event) => { setInView(event.target.checked); }} className="size-4 accent-accent" />
                Only what the map shows now
              </label>
              <ItemList items={events} fresh={fresh} empty="No events in the layers that are on. Check the layer list for sources that did not answer." onOpen={open} />
            </>
          ) : tab === "wars" ? (
            <WarList wars={wars} on={layers.includes("control")} query={queries[CONTROL]} onTurnOn={() => { toggle("control"); }} onGo={goToWar} />
          ) : tab === "news" ? (
            headlines.error ? (
              <div className="px-4 py-3">
                <StatusLabel tone="bad">News is unavailable</StatusLabel>
                <p className="mt-1">{message(headlines.error)}</p>
                <button type="button" onClick={() => void headlines.refetch()} className="mt-2 min-h-9 border border-line px-3 font-medium text-accent hover:bg-accent-soft">Try again</button>
              </div>
            ) : headlines.data ? (
              <>
                <p className="px-4 py-2 text-sm text-muted">English headlines from the newest quarter-hour that match a list of security and disaster words. From the GDELT Project.</p>
                <ItemList items={headlines.data.items.map((item) => ({ layer: "headlines", item }))} empty="No headline in the newest quarter-hour matched." onOpen={open} />
              </>
            ) : <p role="status" className="px-4 py-3 text-muted">Loading headlines…</p>
          ) : (
            <Briefing choices={choices} waiting={headlines.isPending || queries.some((query, index) => query.isLoading && layerOf(LAYER_IDS[index] as LayerId).group === "Events")} onSelect={open} />
          )}
        </aside>
      </div>
    </div>
  );
}

function Choice({ pressed, onClick, children }: { pressed: boolean; onClick: () => void; children: string }) {
  return (
    <button type="button" aria-pressed={pressed} onClick={onClick} className="min-h-8 border border-line px-1.5 text-sm hover:bg-accent-soft aria-pressed:border-accent aria-pressed:bg-accent-soft aria-pressed:font-medium aria-pressed:text-accent">
      {children}
    </button>
  );
}

export interface LayerQuery {
  data?: { items: MapItem[]; problems: string[] } | undefined;
  error: Error | null;
  isFetching: boolean;
  refetch: () => Promise<unknown>;
}
function LayerRow({ id, on, count, query, onToggle }: { id: LayerId; on: boolean; count: number; query: LayerQuery | undefined; onToggle: () => void }) {
  const { label, color } = layerOf(id);
  const oldest = query?.data?.items[0]?.retrievedAt;
  return (
    <div className="py-px">
      <label className="flex min-h-6 text-sm items-center gap-2">
        <input type="checkbox" checked={on} onChange={onToggle} className="size-4 shrink-0 accent-accent" />
        <svg aria-hidden="true" viewBox="0 0 10 10" className="size-3 shrink-0"><circle cx="5" cy="5" r="4.2" fill={color} stroke="var(--ink)" strokeWidth="0.8" /></svg>
        <span className="min-w-0 flex-1">{label}</span>
        {on && query?.data ? <span className="text-sm text-muted tabular-nums">{count.toLocaleString()}</span> : null}
      </label>
      {on ? (
        <div className="pl-6 text-xs">
          {query?.error ? (
            <p className="text-sm">
              <StatusLabel tone="bad">{query.data ? "Update failed" : "Unavailable"}</StatusLabel>{" "}
              {message(query.error)}{query.data && oldest ? ` Showing data from ${describeAge(oldest)}.` : ""}{" "}
              <button type="button" onClick={() => void query.refetch()} className="min-h-6 text-accent underline">Try again<span className="sr-only"> with {label}</span></button>
            </p>
          ) : null}
          {query?.isFetching && !query.data ? <p role="status" className="text-muted">Loading…</p> : null}
          {query?.data?.problems.map((problem) => <p key={problem}><StatusLabel tone="warn">Incomplete</StatusLabel> {problem}</p>)}
        </div>
      ) : null}
    </div>
  );
}

function ItemList({ items, fresh, empty, onOpen }: { items: Selection[]; fresh?: ReadonlySet<string>; empty: string; onOpen: (selection: Selection) => void }) {
  if (items.length === 0) return <p className="px-4 py-3 text-muted">{empty}</p>;
  return (
    <>
      {items.length > LIST_LENGTH ? <p className="px-4 pb-2 text-sm text-muted">Newest {LIST_LENGTH} of {items.length.toLocaleString()}.</p> : null}
      <ul>
        {items.slice(0, LIST_LENGTH).map((selection) => (
          <li key={`${selection.layer} ${selection.item.id}`} className="border-t border-line">
            <button type="button" onClick={() => { onOpen(selection); }} className="block w-full px-3 py-1.5 text-left text-sm/5 hover:bg-accent-soft">
              <span className="block wrap-anywhere">{fresh?.has(`${selection.layer} ${selection.item.id}`) ? <span className="mr-1.5 border border-accent px-1 text-xs font-medium text-accent">New</span> : null}{selection.item.title}</span>
              <span className="block text-xs text-muted">
                {selection.layer === "headlines" ? selection.item.facts[0]?.[1] : layerOf(selection.layer).label}
                {selection.item.time === undefined ? "" : `, ${describeAge(new Date(selection.item.time).toISOString())}`}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}

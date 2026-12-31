import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { z } from "zod";
import { StatusLabel } from "../components/status";
import { apiFeed, ApiError } from "../lib/api";
import { parseJson, readFeed, unreadable, type FeedFile } from "./read";
import { OVERLAYS, type Overlay } from "./view";

export interface OverlayPicture {
  id: Overlay;
  tiles: string;
  tileSize: number;
  maxzoom: number;
  attribution: string;
  opacity: number;
}

const RADAR_HOST = "https://tilecache.rainviewer.com";
const index = z.object({ host: z.literal(RADAR_HOST), radar: z.object({ past: z.array(z.object({ time: z.number(), path: z.string().regex(/^\/v2\/radar\/[\w-]+$/) })).min(1) }) });
/** One picture for each half hour of the last two, oldest first. Fewer pictures keep within the 100 a minute that RainViewer allows. */
export function parseRadar(file: FeedFile): { time: number; tiles: string }[] {
  const { host, radar } = parseJson(file.text, index);
  const last = radar.past.length - 1;
  const frames = radar.past.filter((_, at) => (last - at) % 3 === 0).slice(-5).map(({ time, path }) => ({ time: time * 1_000, tiles: `${host}${path}/512/{z}/{x}/{y}/2/1_1.png` }));
  if (frames.length === 0) throw unreadable();
  return frames;
}

const DWD = "https://maps.dwd.de/geoserver/dwd/wms";
const dwd = (layer: string) => `${DWD}?service=WMS&version=1.3.0&request=GetMap&layers=${layer}&styles=&crs=EPSG:3857&bbox={bbox-epsg-3857}&width=512&height=512&format=image/png&transparent=true`;
const STILL: Record<"temperature" | "clouds", OverlayPicture> = {
  temperature: { id: "temperature", tiles: dwd("Icon_reg025_fd_sl_T2M"), tileSize: 512, maxzoom: 7, attribution: "DWD", opacity: 0.6 },
  clouds: { id: "clouds", tiles: dwd("Satellite_worldmosaic_3km_world_ir108_3h"), tileSize: 512, maxzoom: 7, attribution: "DWD", opacity: 0.65 },
};
const link = "underline";

/** Loads the picture, hands it to the map and explains it. */
export function OverlayPanel({ overlay, broken, onPicture }: { overlay: Exclude<Overlay, "none">; broken: boolean; onPicture: (picture: OverlayPicture | undefined) => void }) {
  return (
    <section aria-label="Weather on the map" className="absolute bottom-8 left-2 max-w-64 border border-line bg-panel px-3 py-2 text-xs lg:bottom-3">
      <h2 className="font-semibold">{OVERLAYS[overlay]}</h2>
      {broken ? <p><StatusLabel tone="warn">Incomplete</StatusLabel> Part of the picture did not load. Gaps do not mean clear weather.</p> : null}
      {overlay === "radar" ? <Radar onPicture={onPicture} /> : <Still overlay={overlay} onPicture={onPicture} />}
    </section>
  );
}

const About = ({ children }: { children: string }) => <details><summary className="min-h-6 w-fit cursor-pointer leading-6">What this shows</summary><p className="text-muted">{children}</p></details>;

function Still({ overlay, onPicture }: { overlay: "temperature" | "clouds"; onPicture: (picture: OverlayPicture | undefined) => void }) {
  useEffect(() => {
    onPicture(STILL[overlay]);
    return () => { onPicture(undefined); };
  }, [overlay, onPicture]);
  return (
    <>
      <About>{overlay === "temperature" ? "Air near the ground, from the German weather service’s world model. Loads slowly." : "Infrared satellite picture, every 3 hours. Bright colors are high, cold cloud tops, often storms. Loads slowly."}</About>
      <p className="text-muted"><a href="https://www.dwd.de/EN/service/copyright/copyright_node.html" target="_blank" rel="noopener noreferrer" className={link}>Deutscher Wetterdienst</a>, CC BY 4.0, shown see-through.</p>
      {overlay === "temperature" ? (
        <details className="mt-1"><summary className="w-fit cursor-pointer">Colors</summary><img src={`${DWD}?service=WMS&version=1.3.0&request=GetLegendGraphic&layer=Icon_reg025_fd_sl_T2M&format=image/png`} alt="Color scale in °C, from violet for the coldest through blue, green and yellow to dark red for the hottest." className="mt-1 h-64 bg-white" /></details>
      ) : null}
    </>
  );
}

function Radar({ onPicture }: { onPicture: (picture: OverlayPicture | undefined) => void }) {
  const { data, error, refetch } = useQuery({ queryKey: ["radar"], queryFn: async ({ signal }) => parseRadar(await readFeed(await apiFeed("/api/map/radar", signal))), staleTime: 5 * 60_000, refetchInterval: 10 * 60_000, retry: false });
  const [chosen, setChosen] = useState<number>();
  const [playing, setPlaying] = useState(false);
  const last = (data?.length ?? 1) - 1;
  const at = Math.min(chosen ?? last, last);
  const frame = data?.[at];
  const tiles = frame?.tiles;
  const picture = useMemo((): OverlayPicture | undefined => (tiles ? { id: "radar", tiles, tileSize: 512, maxzoom: 7, attribution: "RainViewer", opacity: 0.8 } : undefined), [tiles]);
  useEffect(() => { onPicture(picture); }, [picture, onPicture]);
  useEffect(() => () => { onPicture(undefined); }, [onPicture]);
  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(() => { setChosen((before) => ((before ?? last) + 1) % (last + 1)); }, 1_500);
    return () => { clearInterval(timer); };
  }, [playing, last]);
  const time = frame ? new Date(frame.time).toISOString().slice(11, 16) : "";
  return (
    <>
      {error ? <p><StatusLabel tone="bad">{data ? "Radar stopped updating" : "Radar is unavailable"}</StatusLabel> {error instanceof ApiError ? error.message : ""} <button type="button" onClick={() => void refetch()} className="min-h-6 text-accent underline">Try again</button></p> : null}
      {frame ? (
        <div className="my-1 flex items-center gap-2">
          <button type="button" onClick={() => { setPlaying(!playing); }} className="min-h-7 border border-line px-2 hover:bg-accent-soft">{playing ? "Stop" : "Play"}</button>
          <input type="range" aria-label="Time of the picture" aria-valuetext={`${time} UTC`} min={0} max={last} value={at} onChange={(event) => { setPlaying(false); setChosen(Number(event.target.value)); }} className="min-w-0 flex-1 accent-accent" />
          <span className="font-mono">{time} UTC</span>
        </div>
      ) : error ? null : <p role="status" className="text-muted">Loading radar…</p>}
      <About>Rain and snow seen by ground radar. Most of Africa, Asia’s interior and the oceans have none, so an empty area is not proof of dry weather.</About>
      <p className="text-muted"><a href="https://www.rainviewer.com/" target="_blank" rel="noopener noreferrer" className={link}>Weather data by RainViewer</a></p>
    </>
  );
}

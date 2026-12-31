import type { FeatureCollection } from "geojson";
import { AttributionControl, Map as MapLibre, NavigationControl, setWorkerUrl, type GeoJSONSource, type MapLayerMouseEvent } from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import "maplibre-gl/dist/maplibre-gl.css";
import { useEffect, useRef, useState } from "react";
import { LAYER_IDS, layerOf, type LayerId } from "./layers";
import type { MapItem } from "./parse";
import type { View } from "./view";

// From our own address, because the Content-Security-Policy does not allow blob: workers.
setWorkerUrl(workerUrl);

export type Bounds = [west: number, south: number, east: number, north: number];
export interface Selection {
  layer: LayerId | "headlines";
  item: MapItem;
}
interface Props {
  start: Pick<View, "lat" | "lon" | "zoom">;
  dark: boolean;
  shown: Partial<Record<LayerId, MapItem[]>>;
  selected: Selection | undefined;
  /** Changes when the map should move there. */
  target: Pick<View, "lat" | "lon" | "zoom"> | undefined;
  onMove: (view: Pick<View, "lat" | "lon" | "zoom">, bounds: Bounds) => void;
  onSelect: (layer: LayerId, id: string) => void;
}

const SELECTED = "selected";
const styleUrl = (dark: boolean) => `https://tiles.openfreemap.org/styles/${dark ? "dark" : "positron"}`;

const toGeoJson = (items: readonly MapItem[]): FeatureCollection => ({
  type: "FeatureCollection",
  features: items.flatMap(({ id, at, weight }) => (at ? [{ type: "Feature" as const, geometry: { type: "Point" as const, coordinates: [at.lon, at.lat] }, properties: { id, weight } }] : [])),
});

export function WorldMap({ start, dark, shown, selected, target, onMove, onSelect }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<MapLibre>();
  const [problem, setProblem] = useState<string>();
  // Counts style loads. Each one clears the layers, so they are added again.
  const [styled, setStyled] = useState(0);
  const latest = useRef({ start, dark, onMove, onSelect });
  useEffect(() => {
    latest.current = { ...latest.current, onMove, onSelect };
  }, [onMove, onSelect]);

  useEffect(() => {
    if (!box.current) return;
    const first = latest.current;
    let created: MapLibre;
    try {
      created = new MapLibre({
        container: box.current, style: styleUrl(first.dark), center: [first.start.lon, first.start.lat], zoom: first.start.zoom,
        attributionControl: false, dragRotate: false, pitchWithRotate: false, maxPitch: 0,
      });
    } catch {
      // Known only after trying, and it happens at most once.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setProblem("This browser cannot draw the map, because WebGL is off or missing. The lists still work.");
      return;
    }
    created.touchZoomRotate.disableRotation();
    created.addControl(new NavigationControl({ showCompass: false }), "top-right");
    created.addControl(new AttributionControl({ compact: false }), "bottom-right");
    const report = () => {
      const { lng, lat } = created.getCenter().wrap();
      const bounds = created.getBounds();
      latest.current.onMove({ lat, lon: lng, zoom: created.getZoom() }, [bounds.getWest(), bounds.getSouth(), bounds.getEast(), bounds.getNorth()]);
    };
    created.on("moveend", report);
    created.on("load", report);
    created.on("style.load", () => {
      setProblem(undefined);
      setStyled((count) => count + 1);
    });
    created.on("error", () => {
      if (!created.isStyleLoaded()) setProblem("The background map from OpenFreeMap did not load completely. The lists still work.");
    });
    const click = (event: MapLayerMouseEvent) => {
      const feature = event.features?.[0];
      const id: unknown = feature?.properties.id;
      if (feature && typeof id === "string") latest.current.onSelect(feature.source as LayerId, id);
    };
    for (const id of LAYER_IDS) {
      created.on("click", id, click);
      created.on("mouseenter", id, () => { created.getCanvas().style.cursor = "pointer"; });
      created.on("mouseleave", id, () => { created.getCanvas().style.cursor = ""; });
    }
    setMap(created);
    return () => {
      created.remove();
    };
  }, []);

  const drawnDark = useRef(dark);
  useEffect(() => {
    if (!map || drawnDark.current === dark) return;
    drawnDark.current = dark;
    map.setStyle(styleUrl(dark), { diff: false });
  }, [map, dark]);

  useEffect(() => {
    if (!map || styled === 0) return;
    // Places first, so events are drawn on top of them.
    for (const id of [...LAYER_IDS].reverse()) {
      const data = toGeoJson(shown[id] ?? []);
      const source = map.getSource<GeoJSONSource>(id);
      if (source) {
        void source.setData(data);
        continue;
      }
      map.addSource(id, { type: "geojson", data });
      map.addLayer({
        id, type: "circle", source: id,
        layout: { "circle-sort-key": ["get", "weight"] },
        paint: {
          "circle-color": layerOf(id).color,
          "circle-opacity": 0.8,
          "circle-stroke-color": dark ? "#0b0f11" : "#1a2124",
          "circle-stroke-width": 0.8,
          "circle-radius": ["interpolate", ["linear"], ["zoom"], 1, ["+", 2.2, ["*", 1.8, ["get", "weight"]]], 6, ["+", 5, ["*", 3, ["get", "weight"]]], 12, ["+", 8, ["*", 4, ["get", "weight"]]]],
        },
      });
    }
  }, [map, styled, shown, dark]);

  useEffect(() => {
    if (!map || styled === 0) return;
    const data = toGeoJson(selected ? [selected.item] : []);
    const source = map.getSource<GeoJSONSource>(SELECTED);
    if (source) {
      void source.setData(data);
      return;
    }
    map.addSource(SELECTED, { type: "geojson", data });
    map.addLayer({ id: SELECTED, type: "circle", source: SELECTED, paint: { "circle-radius": 14, "circle-opacity": 0, "circle-stroke-width": 2.5, "circle-stroke-color": dark ? "#ffffff" : "#0f5a6e" } });
  }, [map, styled, selected, dark]);

  useEffect(() => {
    if (!map || !target) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    map.easeTo({ center: [target.lon, target.lat], zoom: target.zoom, duration: still ? 0 : 700 });
  }, [map, target]);

  return (
    <div className="relative size-full min-h-0">
      <div ref={box} role="region" aria-label="World map. Everything on it is also in the list." className="size-full" />
      {problem ? <p role="status" className="absolute inset-x-3 top-3 max-w-md border-l-4 border-warn bg-panel px-3 py-2 text-sm">{problem}</p> : null}
    </div>
  );
}

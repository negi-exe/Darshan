import type { FeatureCollection, Geometry } from "geojson";
import { AttributionControl, Map as MapLibre, NavigationControl, setWorkerUrl, type GeoJSONSource, type MapLayerMouseEvent, type RasterTileSource } from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import "maplibre-gl/dist/maplibre-gl.css";
import { useEffect, useRef, useState } from "react";
import { LAYER_IDS, layerOf, type LayerId } from "./layers";
import type { MapItem } from "./parse";
import { nightArea } from "./night";
import type { OverlayPicture } from "./overlay";
import type { Background, View } from "./view";
import { type WarState } from "./wars";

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
  background: Background;
  overlay: OverlayPicture | undefined;
  /** Called with true when part of the weather picture did not load. */
  onOverlay: (broken: boolean) => void;
  /** Shades the half of the world where the sun is down. */
  showNight: boolean;
  wars: readonly WarState[];
  shown: Partial<Record<LayerId, MapItem[]>>;
  selected: Selection | undefined;
  /** Changes when the map should move there. */
  target: Pick<View, "lat" | "lon" | "zoom"> | undefined;
  onMove: (view: Pick<View, "lat" | "lon" | "zoom">, bounds: Bounds) => void;
  onSelect: (layer: LayerId, id: string) => void;
  onWar: (id: string) => void;
}

const SELECTED = "selected";
const WAR_NAMES = "war-names";
/** From this zoom level on, a war shows as areas and towns instead of its name. */
const WAR_ZOOM = 4.4;
const styleUrl = (dark: boolean) => `https://tiles.openfreemap.org/styles/${dark ? "dark" : "positron"}`;

const toGeoJson = (items: readonly MapItem[]): FeatureCollection => ({
  type: "FeatureCollection",
  features: items.flatMap(({ id, at, weight, color }) => (at ? [{ type: "Feature" as const, geometry: { type: "Point" as const, coordinates: [at.lon, at.lat] }, properties: { id, weight, ...(color ? { color } : {}) } }] : [])),
});

const collect = (shapes: { geometry: Geometry; properties?: Record<string, unknown> }[]): FeatureCollection => ({
  type: "FeatureCollection",
  features: shapes.map(({ geometry, properties = {} }) => ({ type: "Feature", geometry, properties })),
});
/** Creates the source, or gives it new data. Says whether it is new, so its layers can be added. */
function fill(map: MapLibre, id: string, data: FeatureCollection): boolean {
  const source = map.getSource<GeoJSONSource>(id);
  if (source) void source.setData(data);
  else map.addSource(id, { type: "geojson", data });
  return !source;
}
/** The first layer with names, so pictures and areas can go under it. */
const firstLabel = (map: MapLibre) => map.getStyle().layers.find(({ id, type }) => id.startsWith("boundary") || (type === "symbol" && id.startsWith("place")))?.id;

const GIBS = "https://gibs.earthdata.nasa.gov/wmts/epsg3857/best";
/** Yesterday, because today's pictures are still coming in. */
function pictures(background: Exclude<Background, "map">) {
  const day = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
  return background === "satellite"
    ? { tiles: [`${GIBS}/VIIRS_NOAA20_CorrectedReflectance_TrueColor/default/${day}/GoogleMapsCompatible_Level9/{z}/{y}/{x}.jpg`], maxzoom: 9 }
    : { tiles: [`${GIBS}/VIIRS_Black_Marble/default/2016-01-01/GoogleMapsCompatible_Level8/{z}/{y}/{x}.png`], maxzoom: 8 };
}

export function WorldMap({ start, dark, background, overlay, onOverlay, showNight, wars, shown, selected, target, onMove, onSelect, onWar }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<MapLibre>();
  const [problem, setProblem] = useState<string>();
  // Counts style loads. Each one clears the layers, so they are added again.
  const [styled, setStyled] = useState(0);
  const latest = useRef({ start, dark, onMove, onSelect, onWar });
  useEffect(() => {
    latest.current = { ...latest.current, onMove, onSelect, onWar };
  }, [onMove, onSelect, onWar]);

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
    created.on("click", WAR_NAMES, (event) => {
      const id: unknown = event.features?.[0]?.properties.id;
      if (typeof id === "string") latest.current.onWar(id);
    });
    for (const id of [...LAYER_IDS, WAR_NAMES]) {
      if (id !== WAR_NAMES) created.on("click", id, click);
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

  // The picture goes under borders and names, and everything else on top of it.
  useEffect(() => {
    if (!map || styled === 0 || background === "map") return;
    map.addSource("picture", { type: "raster", tileSize: 256, attribution: "NASA GIBS", ...pictures(background) });
    map.addLayer({ id: "picture", type: "raster", source: "picture" }, map.getLayer("night") ? "night" : firstLabel(map));
    return () => {
      // A new style has already removed them.
      if (map.style as unknown && map.getLayer("picture")) map.removeLayer("picture");
      if (map.style as unknown && map.getSource("picture")) map.removeSource("picture");
    };
  }, [map, styled, background]);

  // Names are made for the plain map, so they need more contrast on a picture.
  const onPicture = background !== "map" || (overlay !== undefined && overlay.id !== "radar");
  useEffect(() => {
    if (!map || styled === 0 || !onPicture) return;
    const before = map.getStyle().layers.flatMap(({ id, type }) => (type === "symbol" && id !== WAR_NAMES ? [{ id, color: map.getPaintProperty(id, "text-color"), halo: map.getPaintProperty(id, "text-halo-color") }] : []));
    for (const { id } of before) {
      map.setPaintProperty(id, "text-color", "#ffffff");
      map.setPaintProperty(id, "text-halo-color", "#000000");
    }
    return () => {
      for (const { id, color, halo } of before) {
        if (!(map.style as unknown) || !map.getLayer(id)) continue;
        map.setPaintProperty(id, "text-color", color);
        map.setPaintProperty(id, "text-halo-color", halo);
      }
    };
  }, [map, styled, onPicture]);

  const { id: overlayId, tiles, maxzoom, tileSize, attribution, opacity } = overlay ?? {};
  useEffect(() => {
    if (!map || styled === 0 || !overlayId) return;
    // The library adds the source to the event, but not to its types.
    const failed = (event: object) => { if ("sourceId" in event && event.sourceId === "overlay") onOverlay(true); };
    map.on("error", failed);
    return () => {
      map.off("error", failed);
      if (map.style as unknown && map.getLayer("overlay")) map.removeLayer("overlay");
      if (map.style as unknown && map.getSource("overlay")) map.removeSource("overlay");
    };
  }, [map, styled, overlayId, onOverlay]);
  // Another moment of the same picture only swaps the tiles.
  useEffect(() => {
    if (!map || styled === 0 || !tiles) return;
    onOverlay(false);
    const source = map.getSource<RasterTileSource>("overlay");
    if (source) {
      source.setTiles([tiles]);
      return;
    }
    map.addSource("overlay", { type: "raster", tiles: [tiles], tileSize: tileSize ?? 256, maxzoom: maxzoom ?? 9, attribution: attribution ?? "" });
    map.addLayer({ id: "overlay", type: "raster", source: "overlay", paint: { "raster-opacity": opacity ?? 1, "raster-fade-duration": 0 } }, firstLabel(map));
  }, [map, styled, overlayId, tiles, maxzoom, tileSize, attribution, opacity, onOverlay]);

  useEffect(() => {
    if (!map || styled === 0) return;
    const draw = () => {
      if (fill(map, "night", collect(showNight ? [{ geometry: nightArea(Date.now()) }] : []))) {
        map.addLayer({ id: "night", type: "fill", source: "night", paint: { "fill-color": dark ? "#000000" : "#1b2a4a", "fill-opacity": dark ? 0.38 : 0.16 } }, firstLabel(map));
      }
    };
    draw();
    const timer = setInterval(draw, 60_000);
    return () => { clearInterval(timer); };
  }, [map, styled, showNight, dark]);

  useEffect(() => {
    if (!map || styled === 0) return;
    const areas = collect(wars.flatMap(({ patches }) => patches.map(({ color, ring }) => ({ geometry: { type: "Polygon" as const, coordinates: [ring] }, properties: { color } }))));
    const lines = collect(wars.flatMap(({ fronts }) => (fronts.length > 0 ? [{ geometry: { type: "MultiLineString" as const, coordinates: fronts } }] : [])));
    const names = collect(wars.map(({ war }) => ({ geometry: { type: "Point" as const, coordinates: [war.at.lon, war.at.lat] }, properties: { id: war.id, name: war.name.toUpperCase() } })));
    const above = firstLabel(map);
    if (fill(map, "war-areas", areas)) {
      map.addLayer({ id: "war-areas", type: "fill", source: "war-areas", minzoom: 3.6, paint: { "fill-color": ["get", "color"], "fill-antialias": false, "fill-opacity": ["interpolate", ["linear"], ["zoom"], 3.6, 0, WAR_ZOOM, 0.24, 9, 0.14] } }, above);
    }
    if (fill(map, "war-fronts", lines)) {
      const width = (base: number) => ["interpolate", ["linear"], ["zoom"], 4, base * 0.6, 8, base * 1.4] as ["interpolate", ["linear"], ["zoom"], number, number, number, number];
      map.addLayer({ id: "war-front-glow", type: "line", source: "war-fronts", minzoom: 3.6, layout: { "line-cap": "round" }, paint: { "line-color": "#ff3b30", "line-width": width(11), "line-blur": width(9), "line-opacity": 0.6 } }, above);
      map.addLayer({ id: "war-front", type: "line", source: "war-fronts", minzoom: 3.6, layout: { "line-cap": "round" }, paint: { "line-color": dark ? "#fff1df" : "#7a0f08", "line-width": width(1.8) } }, above);
    }
    if (fill(map, WAR_NAMES, names)) {
      map.addLayer({
        id: WAR_NAMES, type: "symbol", source: WAR_NAMES, maxzoom: WAR_ZOOM,
        layout: { "text-field": ["concat", "◉ ", ["get", "name"]], "text-font": ["Noto Sans Bold"], "text-size": ["interpolate", ["linear"], ["zoom"], 1, 10, 4, 14], "text-letter-spacing": 0.08, "text-allow-overlap": false, "text-padding": 4 },
        paint: { "text-color": dark ? "#ffb4ac" : "#8f1d14", "text-halo-color": dark ? "#1a0503" : "#ffffff", "text-halo-width": 1.6 },
      });
    }
  }, [map, styled, wars, dark]);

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
        id, type: "circle", source: id, minzoom: layerOf(id).minZoom ?? 0,
        layout: { "circle-sort-key": ["get", "weight"] },
        paint: {
          "circle-color": ["coalesce", ["get", "color"], layerOf(id).color],
          "circle-opacity": id === "heat" ? 0.55 : 0.8,
          "circle-stroke-color": dark ? "#0b0f11" : "#1a2124",
          "circle-stroke-width": id === "control" ? 0.5 : 0.8,
          "circle-radius": id === "control" ? ["interpolate", ["linear"], ["zoom"], 4, ["+", 1.4, ["*", 0.8, ["get", "weight"]]], 7, ["+", 2.6, ["*", 1.6, ["get", "weight"]]], 12, ["+", 7, ["*", 3, ["get", "weight"]]]] : ["interpolate", ["linear"], ["zoom"], 1, ["+", 2.2, ["*", 1.8, ["get", "weight"]]], 6, ["+", 5, ["*", 3, ["get", "weight"]]], 12, ["+", 8, ["*", 4, ["get", "weight"]]]],
        },
      });
    }
    if (map.getLayer(WAR_NAMES)) map.moveLayer(WAR_NAMES);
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

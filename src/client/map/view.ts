import { LAYER_IDS, layerOf, RANGES, type LayerId, type Range } from "./layers";

export interface View {
  lat: number;
  lon: number;
  zoom: number;
  range: Range;
  layers: LayerId[];
  background: Background;
  overlay: Overlay;
}

export const BACKGROUNDS = { map: "Map", satellite: "Satellite, yesterday", lights: "City lights, 2016" } as const;
export type Background = keyof typeof BACKGROUNDS;

/** Weather pictures over the map. */
export const OVERLAYS = { none: "None", radar: "Rain radar", temperature: "Temperature", clouds: "Clouds" } as const;
export type Overlay = keyof typeof OVERLAYS;

export const REGIONS: Readonly<Record<string, Pick<View, "lat" | "lon" | "zoom">>> = {
  World: { lat: 25, lon: 20, zoom: 1.3 },
  "Middle East": { lat: 29, lon: 45, zoom: 3.6 },
  Europe: { lat: 51, lon: 15, zoom: 3.4 },
  Africa: { lat: 3, lon: 20, zoom: 2.6 },
  Asia: { lat: 28, lon: 95, zoom: 2.7 },
  Americas: { lat: 12, lon: -85, zoom: 2 },
  Oceania: { lat: -20, lon: 145, zoom: 2.9 },
};

export const DEFAULT_VIEW: View = { ...(REGIONS.World as Pick<View, "lat" | "lon" | "zoom">), range: "7d", background: "map", overlay: "none", layers: LAYER_IDS.filter((id) => layerOf(id).on) };

/** Reads the part of the address after the #, which is never sent to a server. Bad values fall back. */
export function readView(hash: string): View {
  const params = new URLSearchParams(hash.replace(/^#/, ""));
  const number = (name: string, min: number, max: number, fallback: number) => {
    const text = params.get(name);
    const value = Number(text);
    return text && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
  };
  const range = params.get("range") ?? "";
  const layers = params.get("layers");
  const background = params.get("background") ?? "";
  const overlay = params.get("overlay") ?? "";
  return {
    lat: number("lat", -85, 85, DEFAULT_VIEW.lat),
    lon: number("lon", -180, 180, DEFAULT_VIEW.lon),
    zoom: number("zoom", 0, 18, DEFAULT_VIEW.zoom),
    range: Object.hasOwn(RANGES, range) ? (range as Range) : DEFAULT_VIEW.range,
    background: Object.hasOwn(BACKGROUNDS, background) ? (background as Background) : DEFAULT_VIEW.background,
    overlay: Object.hasOwn(OVERLAYS, overlay) ? (overlay as Overlay) : DEFAULT_VIEW.overlay,
    layers: layers === null ? DEFAULT_VIEW.layers : LAYER_IDS.filter((id) => layers.split(",").includes(id)),
  };
}

export function writeView({ lat, lon, zoom, range, layers, background, overlay }: View): string {
  return `#lat=${lat.toFixed(3)}&lon=${lon.toFixed(3)}&zoom=${zoom.toFixed(2)}&range=${range}&layers=${layers.join(",")}${background === "map" ? "" : `&background=${background}`}${overlay === "none" ? "" : `&overlay=${overlay}`}`;
}

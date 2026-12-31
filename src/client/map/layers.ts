import { queryOptions } from "@tanstack/react-query";
import { recentSlices, type FeedId } from "../../shared/map";
import { apiFeed, ApiError, ownFile, wikipediaPages } from "../lib/api";
import * as parse from "./parse";
import type { MapItem, Parsed } from "./parse";
import { readFeed, type FeedFile } from "./read";
import { parseWars, WAR_PAGES, type WarState } from "./wars";

export const RANGES = { "24h": "24 hours", "7d": "7 days", "30d": "30 days" } as const;
export type Range = keyof typeof RANGES;
const DAY_MS = 86_400_000;
const RANGE_MS: Record<Range, number> = { "24h": DAY_MS, "7d": 7 * DAY_MS, "30d": 30 * DAY_MS };

export interface LayerData {
  items: MapItem[];
  /** Parts that failed or could not be read. The rest is still shown. */
  problems: string[];
  /** Only for the layer about who holds each town. */
  wars?: WarState[];
}

interface Layer {
  label: string;
  /** Tells layers apart. Never a status, and always beside the layer's name. */
  color: string;
  group: "Events" | "War zones" | "Movement" | "Places";
  /** Drawn only from this zoom level on. */
  minZoom?: number;
  about: string;
  credit: { text: string; url: string };
  on: boolean;
  /** Whether the time range hides older items. The others say in "about" what they cover. */
  timed: boolean;
  refreshMinutes: number;
  load: (range: Range, signal: AbortSignal) => Promise<LayerData>;
}

export const file = async (feed: FeedId, signal: AbortSignal) => readFeed(await apiFeed(`/api/map/${feed}`, signal));
const single = (feed: FeedId, read: (file: FeedFile) => Parsed) => async (_range: Range, signal: AbortSignal) => finish([read(await file(feed, signal))]);
const sites = (kind: parse.SiteKind) => async (_range: Range, signal: AbortSignal) => finish([parse.parseSites(await readFeed(await ownFile("/map/sites.json", signal)), kind)]);

export function finish(parts: Parsed[], problems: string[] = []): LayerData {
  const skipped = parts.reduce((sum, part) => sum + part.skipped, 0);
  return {
    items: parts.flatMap((part) => part.items),
    problems: skipped > 0 ? [...problems, `${skipped} ${skipped === 1 ? "entry" : "entries"} could not be read and ${skipped === 1 ? "is" : "are"} not shown.`] : problems,
  };
}

/** Keeps what worked. Fails only when every part failed. */
async function gather(parts: { name: string; load: () => Promise<Parsed | null> }[], signal: AbortSignal, atOnce = 4) {
  const good: Parsed[] = [];
  const failed: { name: string; error: unknown }[] = [];
  const queue = [...parts];
  await Promise.all(
    Array.from({ length: atOnce }, async () => {
      for (let part = queue.shift(); part; part = queue.shift()) {
        try {
          const result = await part.load();
          if (result) good.push(result);
        } catch (error) {
          signal.throwIfAborted();
          failed.push({ name: part.name, error });
        }
      }
    }),
  );
  if (good.length === 0 && failed.length > 0) throw failed[0]?.error;
  return { good, failed };
}

const reason = (error: unknown) => (error instanceof ApiError ? error.message : "It could not be read.");

async function loadReports(_range: Range, signal: AbortSignal): Promise<LayerData> {
  const slices = recentSlices(Date.now());
  const { good, failed } = await gather(
    slices.map((slice) => ({
      name: slice,
      load: async () => {
        const response = await apiFeed(`/api/map/reports?slice=${slice}`, signal);
        return response.status === 204 ? null : parse.parseReports(await readFeed(response));
      },
    })),
    signal,
  );
  if (good.length === 0) throw new ApiError("server", "GDELT has published nothing in the last few hours.");
  // The newest one or two are often not out yet. More than that is worth saying.
  const missing = slices.length - good.length;
  const data = finish(good, missing > 2 ? [`${missing} of the last ${slices.length} quarter-hours are missing.${failed.length > 0 ? ` ${reason(failed[0]?.error)}` : ""}`] : []);
  return { ...data, items: [...new Map(data.items.map((item) => [`${item.link ?? ""} ${item.title}`, item])).values()] };
}

export async function loadInternet(_range: Range, signal: AbortSignal): Promise<LayerData> {
  const [alerts, places] = await Promise.all([file("internet", signal), ownFile("/map/sites.json", signal).then(readFeed)]);
  return finish([parse.parseInternet(alerts, places)]);
}

async function loadWars(_range: Range, signal: AbortSignal): Promise<LayerData> {
  const { wars, missing, skipped } = parseWars(await readFeed(await wikipediaPages(WAR_PAGES, signal)));
  return {
    ...finish([{ items: wars.flatMap(({ items }) => items), skipped }], missing.length > 0 ? [`The map of ${missing.join(", ")} could not be read.`] : []),
    wars,
  };
}

async function loadCameras(_range: Range, signal: AbortSignal): Promise<LayerData> {
  const { good, failed } = await gather(
    [
      { name: "Finland", load: async () => parse.parseFinnishCameras(await file("cameras-fi", signal)) },
      { name: "London", load: async () => parse.parseLondonCameras(await file("cameras-london", signal)) },
      { name: "Singapore", load: async () => parse.parseSingaporeCameras(await file("cameras-sg", signal)) },
    ],
    signal,
  );
  return finish(good, failed.map(({ name, error }) => `${name} is missing. ${reason(error)}`));
}

export const LAYERS = {
  reports: {
    label: "Reported fighting", color: "#ff5c57", group: "Events", on: true, timed: true, refreshMinutes: 15,
    about: "Last 4 hours. Software reads these from news articles, so some are wrong or old.",
    credit: { text: "GDELT Project", url: "https://www.gdeltproject.org/" }, load: loadReports,
  },
  conflicts: {
    label: "Recorded conflict", color: "#ff9f43", group: "Events", on: true, timed: false, refreshMinutes: 720,
    about: "Researched events from the newest monthly release. Not live, and not affected by the time range.",
    credit: { text: "UCDP Candidate Events, CC BY 4.0", url: "https://ucdp.uu.se/downloads/" }, load: single("conflicts", parse.parseConflicts),
  },
  quakes: {
    label: "Earthquakes", color: "#f7d354", group: "Events", on: true, timed: true, refreshMinutes: 2,
    about: "Magnitude 2.5 and up. For 30 days, 4.5 and up.",
    credit: { text: "U.S. Geological Survey", url: "https://earthquake.usgs.gov/" },
    load: async (range, signal) => finish([parse.parseQuakes(await file(range === "30d" ? "quakes-month" : "quakes-week", signal))]),
  },
  natural: {
    label: "Storms, fires, volcanoes", color: "#4fd1a5", group: "Events", on: true, timed: true, refreshMinutes: 30,
    about: "The newest position of each event. Sea ice is left out.",
    credit: { text: "NASA EONET", url: "https://eonet.gsfc.nasa.gov/" }, load: single("natural", parse.parseNatural),
  },
  disasters: {
    label: "Disaster alerts", color: "#c792ff", group: "Events", on: true, timed: true, refreshMinutes: 10,
    about: "Automatic impact estimates. Small earthquakes are left out.",
    credit: { text: "GDACS", url: "https://www.gdacs.org/" }, load: single("disasters", parse.parseDisasters),
  },
  weather: {
    label: "Weather warnings, US", color: "#3f7cff", group: "Events", on: true, timed: false, refreshMinutes: 5,
    about: "Severe and extreme warnings in force. The count includes those for whole counties, which have no outline and are only in the list.",
    credit: { text: "US National Weather Service", url: "https://www.weather.gov/" }, load: single("weather-us", parse.parseWeather),
  },
  volcanoes: {
    label: "Volcanoes", color: "#ff3d8b", group: "Events", on: true, timed: false, refreshMinutes: 360,
    about: "Active volcanoes in the newest weekly report. Preliminary, and not a complete list.",
    credit: { text: "Global Volcanism Program, Smithsonian Institution", url: "https://volcano.si.edu/" }, load: single("volcanoes", parse.parseVolcanoes),
  },
  internet: {
    label: "Internet disruption", color: "#c9ced1", group: "Events", on: true, timed: false, refreshMinutes: 10,
    about: "Countries where a measured internet signal is below normal now. A small drop is often routine.",
    credit: { text: "IODA, Georgia Institute of Technology", url: "https://ioda.inetintel.cc.gatech.edu/" }, load: loadInternet,
  },
  control: {
    label: "Who holds each town", color: "#4a90ff", group: "War zones", on: true, timed: false, refreshMinutes: 360, minZoom: 4.4,
    about: "Zoom in to a war to see it. Wikipedia editors record who holds each town from news reports. Darshan estimates the shaded areas and front lines from the nearest towns, so they are not exact.",
    credit: { text: "Wikipedia contributors, CC BY-SA 4.0", url: "https://en.wikipedia.org/wiki/Module:Russo-Ukrainian_war_detailed_map" }, load: loadWars,
  },
  heat: {
    label: "Heat near fighting", color: "#ff7a1a", group: "War zones", on: true, timed: false, refreshMinutes: 60, minZoom: 3.5,
    about: "Zoom in to see it. Fires a satellite saw in the last 24 hours, where fighting was recorded nearby. In Africa’s dry season most are bush fires.",
    credit: { text: "NASA FIRMS", url: "https://www.earthdata.nasa.gov/data/tools/firms" },
    load: async (_range, signal) => {
      const [heat, conflicts] = await Promise.all([file("heat", signal), file("conflicts", signal)]);
      return finish([parse.parseHeat(heat, conflicts)]);
    },
  },
  displaced: {
    label: "People displaced", color: "#e8c7ff", group: "War zones", on: false, timed: false, refreshMinutes: 0,
    about: "Totals for the country people fled from or within, from the newest year with figures.",
    credit: { text: "UNHCR Refugee Population Statistics", url: "https://www.unhcr.org/refugee-statistics/" },
    load: async (_range, signal) => {
      const [totals, countries, places] = await Promise.all([file("displaced", signal), file("displaced-countries", signal), ownFile("/map/sites.json", signal).then(readFeed)]);
      return finish([parse.parseDisplaced(totals, countries, places)]);
    },
  },
  aircraft: {
    label: "Military aircraft", color: "#5cc8ff", group: "Movement", on: true, timed: false, refreshMinutes: 5,
    about: "Only those that broadcast their position near a volunteer’s receiver.",
    credit: { text: "adsb.lol, ODbL", url: "https://www.adsb.lol/" }, load: single("aircraft", parse.parseAircraft),
  },
  ships: {
    label: "Ships, Baltic Sea", color: "#8aa4ff", group: "Movement", on: false, timed: false, refreshMinutes: 1,
    about: "Working ships near Finland. Private boats are left out. No free worldwide feed is available.",
    credit: { text: "Fintraffic / digitraffic.fi, CC BY 4.0", url: "https://www.digitraffic.fi/en/marine-traffic/" },
    load: async (_range, signal) => {
      const [positions, details] = await Promise.all([file("ships", signal), file("ship-details", signal)]);
      return finish([parse.parseShips(positions, details)]);
    },
  },
  cameras: {
    label: "Road cameras", color: "#e6e9ea", group: "Places", on: false, timed: false, refreshMinutes: 60,
    about: "Official public cameras in Finland, London and Singapore. Pictures are a few minutes old.",
    credit: { text: "Fintraffic, CC BY 4.0. Powered by TfL Open Data. LTA, Singapore Open Data Licence", url: "https://github.com/negi-exe/Darshan/blob/main/SOURCES.md" }, load: loadCameras,
  },
  waterways: {
    label: "Straits and canals", color: "#38d9d9", group: "Places", on: true, timed: false, refreshMinutes: 0,
    about: "16 busy shipping routes. Positions only, no traffic data.",
    credit: { text: "Wikidata", url: "https://www.wikidata.org/" }, load: sites("waterways"),
  },
  nuclear: {
    label: "Nuclear power plants", color: "#b8e04a", group: "Places", on: false, timed: false, refreshMinutes: 0,
    about: "Includes some that are planned or shut.",
    credit: { text: "Wikidata", url: "https://www.wikidata.org/" }, load: sites("nuclear"),
  },
  launches: {
    label: "Upcoming launches", color: "#7ef0c0", group: "Places", on: false, timed: false, refreshMinutes: 60,
    about: "The next 25 rocket launches, at their pads.",
    credit: { text: "The Space Devs", url: "https://thespacedevs.com/llapi" }, load: single("launches", parse.parseLaunches),
  },
  bases: {
    label: "Military bases", color: "#d08b6a", group: "Places", on: false, timed: false, refreshMinutes: 0,
    about: "Publicly listed bases. Incomplete, and some are historic.",
    credit: { text: "Wikidata", url: "https://www.wikidata.org/" }, load: sites("bases"),
  },
  spaceports: {
    label: "Launch sites", color: "#f48fd0", group: "Places", on: false, timed: false, refreshMinutes: 0,
    about: "Spaceports and rocket launch sites.",
    credit: { text: "Wikidata", url: "https://www.wikidata.org/" }, load: sites("spaceports"),
  },
} as const satisfies Record<string, Layer>;
export type LayerId = keyof typeof LAYERS;
export const LAYER_IDS = Object.keys(LAYERS) as LayerId[];
export const layerOf = (id: LayerId): Layer => LAYERS[id];

export async function loadHeadlines(signal: AbortSignal): Promise<LayerData> {
  return finish([parse.parseHeadlines(await file("headlines", signal))]);
}

export function inRange(layer: LayerId, items: MapItem[], range: Range, now: number): MapItem[] {
  return layerOf(layer).timed ? items.filter((item) => item.time !== undefined && item.time >= now - RANGE_MS[range]) : items;
}

/** When each item was first seen, by layer. Items in a layer's first answer are not news. */
const seen = new Map<string, Map<string, number>>();
const NEW_FOR_MS = 15 * 60_000;

/** Loads a layer and marks what has appeared since the page was opened. */
export async function loadLayer(id: LayerId, range: Range, signal: AbortSignal): Promise<LayerData & { fresh: ReadonlySet<string> }> {
  const data = await layerOf(id).load(range, signal);
  const key = `${id} ${range === "30d"}`;
  const now = Date.now();
  const before = seen.get(key);
  const times = new Map(data.items.map((item) => [item.id, before ? (before.get(item.id) ?? now) : 0]));
  seen.set(key, times);
  return { ...data, fresh: new Set([...times].filter(([, time]) => now - time < NEW_FOR_MS).map(([item]) => item)) };
}

const MINUTE_MS = 60_000;
/** Shared by the map and the live search, so neither asks twice. */
export const layerQuery = (id: LayerId, range: Range) => {
  const { refreshMinutes } = layerOf(id);
  return queryOptions({
    // Only earthquakes use another file for another range.
    queryKey: ["map", id, id === "quakes" && range === "30d" ? "month" : "week"],
    queryFn: ({ signal }) => loadLayer(id, range, signal),
    staleTime: refreshMinutes ? refreshMinutes * MINUTE_MS : Infinity,
    refetchInterval: refreshMinutes ? refreshMinutes * MINUTE_MS : (false as const),
    refetchOnWindowFocus: true,
    retry: false,
  });
};
export const headlinesQuery = queryOptions({
  queryKey: ["map", "headlines"],
  queryFn: ({ signal }) => loadHeadlines(signal),
  staleTime: 15 * MINUTE_MS,
  refetchInterval: 15 * MINUTE_MS,
  retry: false,
});

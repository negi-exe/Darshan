import { recentSlices, type FeedId } from "../../shared/map";
import { apiFeed, ApiError, ownFile } from "../lib/api";
import * as parse from "./parse";
import type { MapItem, Parsed } from "./parse";
import { readFeed, type FeedFile } from "./read";

export const RANGES = { "24h": "24 hours", "7d": "7 days", "30d": "30 days" } as const;
export type Range = keyof typeof RANGES;
const DAY_MS = 86_400_000;
const RANGE_MS: Record<Range, number> = { "24h": DAY_MS, "7d": 7 * DAY_MS, "30d": 30 * DAY_MS };

export interface LayerData {
  items: MapItem[];
  /** Parts that failed or could not be read. The rest is still shown. */
  problems: string[];
}

interface Layer {
  label: string;
  /** Tells layers apart. Never a status, and always beside the layer's name. */
  color: string;
  group: "Events" | "Movement" | "Places";
  about: string;
  credit: { text: string; url: string };
  on: boolean;
  /** Whether the time range hides older items. The others say in "about" what they cover. */
  timed: boolean;
  refreshMinutes: number;
  load: (range: Range, signal: AbortSignal) => Promise<LayerData>;
}

const file = async (feed: FeedId, signal: AbortSignal) => readFeed(await apiFeed(`/api/map/${feed}`, signal));
const single = (feed: FeedId, read: (file: FeedFile) => Parsed) => async (_range: Range, signal: AbortSignal) => finish([read(await file(feed, signal))]);
const sites = (kind: parse.SiteKind) => async (_range: Range, signal: AbortSignal) => finish([parse.parseSites(await readFeed(await ownFile("/map/sites.json", signal)), kind)]);

function finish(parts: Parsed[], problems: string[] = []): LayerData {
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
    label: "Earthquakes", color: "#f7d354", group: "Events", on: true, timed: true, refreshMinutes: 5,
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
  aircraft: {
    label: "Military aircraft", color: "#5cc8ff", group: "Movement", on: true, timed: false, refreshMinutes: 5,
    about: "Only those that broadcast their position near a volunteer’s receiver.",
    credit: { text: "adsb.lol, ODbL", url: "https://www.adsb.lol/" }, load: single("aircraft", parse.parseAircraft),
  },
  ships: {
    label: "Ships, Baltic Sea", color: "#8aa4ff", group: "Movement", on: false, timed: false, refreshMinutes: 5,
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

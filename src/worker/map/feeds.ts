import { recentSlices, sliceName, type FeedId } from "../../shared/map";

export interface Feed {
  hosts: ReadonlySet<string>;
  /** Addresses to try in order while the answer is 404. Built here, never from what the browser sends. */
  urls: (now: Date, slice: string | undefined) => string[];
  contentType: "application/json" | "text/csv; charset=utf-8" | "application/octet-stream";
  /** How long the browser may reuse the answer. */
  maxAgeSeconds: number;
}

const json = (url: string, maxAgeSeconds: number): Feed => ({
  hosts: new Set([new URL(url).hostname]),
  urls: () => [url],
  contentType: "application/json",
  maxAgeSeconds,
});

const USGS = "https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary";
// GDELT's bucket. Its own hostname does not offer a valid certificate for https.
const GDELT = "https://storage.googleapis.com/data.gdeltproject.org";
const GDELT_HOSTS = new Set(["storage.googleapis.com"]);
const MINUTE = 60;

export const FEEDS: Readonly<Record<FeedId, Feed>> = {
  "quakes-week": json(`${USGS}/2.5_week.geojson`, 4 * MINUTE),
  "quakes-month": json(`${USGS}/4.5_month.geojson`, 15 * MINUTE),
  // Sea ice is left out: icebergs are most of the file and rarely change.
  natural: json("https://eonet.gsfc.nasa.gov/api/v3/events/geojson?days=30&status=all&category=severeStorms,volcanoes,floods,landslides,drought,dustHaze,wildfires", 30 * MINUTE),
  disasters: json("https://www.gdacs.org/gdacsapi/api/events/geteventlist/EVENTS4APP", 10 * MINUTE),
  conflicts: {
    hosts: new Set(["ucdp.uu.se"]),
    urls: conflictUrls,
    contentType: "text/csv; charset=utf-8",
    maxAgeSeconds: 12 * 60 * MINUTE,
  },
  reports: {
    hosts: GDELT_HOSTS,
    urls: (now, slice = sliceName(now.getTime())) => [`${GDELT}/gdeltv2/${slice}.export.CSV.zip`],
    contentType: "application/octet-stream",
    maxAgeSeconds: 24 * 60 * MINUTE,
  },
  headlines: {
    hosts: GDELT_HOSTS,
    // The main list for each quarter-hour is published one minute after it.
    urls: (now) => recentSlices(now.getTime(), 4).map((slice) => `${GDELT}/gdeltv3/gal/${String(BigInt(slice) + 100n)}.gal.json.gz`),
    contentType: "application/octet-stream",
    maxAgeSeconds: 10 * MINUTE,
  },
  // 500 requests a day per address, so this must not refresh more often.
  aircraft: json("https://api.adsb.lol/v2/mil", 4 * MINUTE),
  ships: json("https://meri.digitraffic.fi/api/ais/v1/locations", 4 * MINUTE),
  "ship-details": json("https://meri.digitraffic.fi/api/ais/v1/vessels", 30 * MINUTE),
  "cameras-fi": json("https://tie.digitraffic.fi/api/weathercam/v1/stations", 60 * MINUTE),
  "cameras-london": json("https://api.tfl.gov.uk/Place/Type/JamCam", 60 * MINUTE),
  "cameras-sg": json("https://api.data.gov.sg/v1/transport/traffic-images", 2 * MINUTE),
};

/** UCDP names each monthly file by year and month. The newest is up to a few months old. */
function conflictUrls(now: Date): string[] {
  return [0, 1, 2, 3].map((back) => {
    const month = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - back, 1));
    return `https://ucdp.uu.se/downloads/candidateged/GEDEvent_v${month.getUTCFullYear() % 100}_0_${month.getUTCMonth() + 1}.csv`;
  });
}

/** Only the exact quarter-hours of the last day, so the browser cannot ask for anything else. */
export function isRecentSlice(slice: string, now: Date): boolean {
  return recentSlices(now.getTime(), 96).includes(slice);
}

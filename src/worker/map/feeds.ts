import { recentSlices, sliceName, type FeedId } from "../../shared/map";
import { COMMODITIES, ECONOMIES, ECONOMY_MEASURES, WORLD_MEASURES } from "../../shared/economy";
import { INSTRUMENTS } from "../../shared/markets";
import { isTrendCountry, recentDays } from "../../shared/trends";
import { CITIES } from "../../shared/weather";
import { cityWeatherUrl } from "./search";

export interface Feed {
  hosts: ReadonlySet<string>;
  /** Addresses to try in order while the answer is 404. Built here. Of what the browser sends, only an allowed choice is used. */
  urls: (now: Date, choice: string | undefined) => string[];
  /** One extra value the browser may send, and which ones are accepted. */
  choice?: { name: "slice" | "pair" | "country" | "day"; required: boolean; allows: (value: string, now: Date) => boolean };
  /** Sent in this header. The feed is then for the owner only, and off without the key. */
  key?: { secret: "YOUTUBE_API_KEY"; header: string };
  contentType: "application/json" | "application/xml" | "text/csv; charset=utf-8" | "application/octet-stream" | "text/calendar; charset=utf-8";
  /** How long the browser may reuse the answer. */
  maxAgeSeconds: number;
}

const json = (url: string, maxAgeSeconds: number): Feed => ({
  hosts: new Set([new URL(url).hostname]),
  urls: () => [url],
  contentType: "application/json",
  maxAgeSeconds,
});

const xml = (url: string, maxAgeSeconds: number): Feed => ({ ...json(url, maxAgeSeconds), contentType: "application/xml" });
const dated = (url: (now: Date) => string, maxAgeSeconds: number, contentType: Feed["contentType"] = "application/json"): Feed => ({
  hosts: new Set([new URL(url(new Date(0))).hostname]),
  urls: (now) => [url(now)],
  contentType,
  maxAgeSeconds,
});

const KRAKEN = "https://api.kraken.com/0/public";
export const tickerUrl = (chosen: string, token: boolean) => `${KRAKEN}/Ticker?${token ? "asset_class=tokenized_asset&" : ""}pair=${chosen}`;
const pairs = (token: boolean) => INSTRUMENTS.filter((instrument) => instrument.token === token).map(({ pair }) => pair).join(",");
const SPACE_WEATHER = "https://services.swpc.noaa.gov/products";
const TREASURY = "https://home.treasury.gov/resource-center/data-chart-center/interest-rates/pages/xml?data=daily_treasury_yield_curve&field_tdr_date_value_month=";
const month = (now: Date, back: number) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - back, 1)).toISOString().slice(0, 7).replace("-", "");
const daysAgo = (now: Date, days: number) => new Date(now.getTime() - days * 86_400_000).toISOString().slice(0, 10);

export const USGS = "https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary";
// GDELT's bucket. Its own hostname does not offer a valid certificate for https.
const GDELT = "https://storage.googleapis.com/data.gdeltproject.org";
const GDELT_HOSTS = new Set(["storage.googleapis.com"]);
const WIKI_TOP = "https://wikimedia.org/api/rest_v1/metrics/pageviews/top/en.wikipedia/all-access";
const MINUTE = 60;

export const FEEDS: Readonly<Record<FeedId, Feed>> = {
  "quakes-week": json(`${USGS}/2.5_week.geojson`, 1.5 * MINUTE),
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
    choice: { name: "slice", required: false, allows: isRecentSlice },
    contentType: "application/octet-stream",
    maxAgeSeconds: 24 * 60 * MINUTE,
  },
  headlines: {
    hosts: GDELT_HOSTS,
    // The main list for each quarter-hour is published one minute after it.
    urls: (now, slice) => (slice ? [slice] : recentSlices(now.getTime(), 4)).map(headlineList),
    // The archive asks for a quarter-hour it has missed.
    choice: { name: "slice", required: false, allows: isRecentSlice },
    contentType: "application/octet-stream",
    maxAgeSeconds: 10 * MINUTE,
  },
  // 500 requests a day per address, so this must not refresh more often.
  aircraft: json("https://api.adsb.lol/v2/mil", 4 * MINUTE),
  ships: json("https://meri.digitraffic.fi/api/ais/v1/locations", 45),
  "ship-details": json("https://meri.digitraffic.fi/api/ais/v1/vessels", 30 * MINUTE),
  "cameras-fi": json("https://tie.digitraffic.fi/api/weathercam/v1/stations", 60 * MINUTE),
  "cameras-london": json("https://api.tfl.gov.uk/Place/Type/JamCam", 60 * MINUTE),
  "cameras-sg": json("https://api.data.gov.sg/v1/transport/traffic-images", 2 * MINUTE),
  "weather-us": json("https://api.weather.gov/alerts/active?status=actual&severity=Extreme,Severe", 4 * MINUTE),
  volcanoes: xml("https://volcano.si.edu/news/WeeklyVolcanoRSS.xml", 6 * 60 * MINUTE),
  internet: dated((now) => {
    // Rounded, so the address does not change with every request.
    const until = Math.floor(now.getTime() / 600_000) * 600;
    return `https://api.ioda.inetintel.cc.gatech.edu/v2/outages/alerts?entityType=country&limit=2000&from=${until - 3 * 86_400}&until=${until}`;
  }, 9 * MINUTE),
  // 15 requests an hour per address, so this must not refresh more often.
  launches: json("https://ll.thespacedevs.com/2.3.0/launches/upcoming/?limit=25&mode=normal", 60 * MINUTE),
  // One of three satellites that carry this instrument. The file is rebuilt about every 3 hours.
  heat: { ...json("https://firms.modaps.eosdis.nasa.gov/data/active_fire/noaa-20-viirs-c2/csv/J1_VIIRS_C2_Global_24h.csv", 60 * MINUTE), contentType: "text/csv; charset=utf-8" },
  displaced: dated((now) => `https://api.unhcr.org/population/v1/population/?limit=1000&yearFrom=${now.getUTCFullYear() - 2}&yearTo=${now.getUTCFullYear()}&coo_all=true`, 24 * 60 * MINUTE),
  "displaced-countries": json("https://api.unhcr.org/population/v1/countries/?limit=400", 24 * 60 * MINUTE),
  quotes: json(tickerUrl(pairs(false), false), 10),
  "stock-quotes": json(tickerUrl(pairs(true), true), 10),
  candles: candles(60, 4 * MINUTE),
  "candles-daily": candles(1_440, 30 * MINUTE),
  "fx-rates": dated((now) => `https://api.frankfurter.dev/v1/${daysAgo(now, 35)}..?base=USD`, 60 * MINUTE),
  yields: dated((now) => `${TREASURY}${month(now, 0)}`, 60 * MINUTE, "application/xml"),
  "yields-previous": dated((now) => `${TREASURY}${month(now, 1)}`, 12 * 60 * MINUTE, "application/xml"),
  exploited: json("https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json", 30 * MINUTE),
  outbreaks: json("https://www.who.int/api/news/diseaseoutbreaknews?$orderby=PublicationDateAndTime%20desc&$top=30&$select=Title,OverrideTitle,UseOverrideTitle,PublicationDateAndTime,ItemDefaultUrl", 60 * MINUTE),
  "space-scales": json(`${SPACE_WEATHER}/noaa-scales.json`, 4 * MINUTE),
  "space-kp": json(`${SPACE_WEATHER}/noaa-planetary-k-index.json`, 15 * MINUTE),
  economies: json(worldBank(ECONOMIES.join(";"), Object.keys(WORLD_MEASURES), 4), 24 * 60 * MINUTE),
  economy: {
    ...json(worldBank("XX", [], 1), 24 * 60 * MINUTE),
    urls: (_now, country = "") => [worldBank(country, Object.keys(ECONOMY_MEASURES), 15)],
    choice: { name: "country", required: true, allows: (value) => /^[A-Z]{2}$/.test(value) },
  },
  countries: json("https://api.worldbank.org/v2/country?format=json&per_page=400", 24 * 60 * MINUTE),
  commodities: json(`https://api.imf.org/external/sdmx/3.0/data/dataflow/IMF.RES/PCPS/+/G001.${COMMODITIES.map(({ id }) => id).join("+")}.USD.M?lastNObservations=13`, 12 * 60 * MINUTE),
  "calendar-fed": json("https://www.federalreserve.gov/json/calendar.json", 6 * 60 * MINUTE),
  "calendar-us": json("https://apps.bea.gov/API/signup/release_dates.json", 6 * 60 * MINUTE),
  "calendar-eu": { ...json("https://ec.europa.eu/eurostat/o/calendars/eventsIcal?theme=0&category=0", 12 * 60 * MINUTE), contentType: "text/calendar; charset=utf-8" },
  // One request for every city. Each city counts as one call of the 10,000 a day.
  "city-weather": json(cityWeatherUrl(CITIES), 30 * MINUTE),
  radar: json("https://api.rainviewer.com/public/weather-maps.json", 5 * MINUTE),
  searches: {
    ...xml("https://trends.google.com/trending/rss", 15 * MINUTE),
    urls: (_now, country = "") => [`https://trends.google.com/trending/rss?geo=${country}`],
    choice: { name: "country", required: true, allows: isTrendCountry },
  },
  "wiki-top": {
    ...json(WIKI_TOP, 60 * MINUTE),
    urls: (now, day) => (day ? [day] : recentDays(now.getTime(), 1, 2)).map((date) => `${WIKI_TOP}/${date.replaceAll("-", "/")}`),
    // The day before the newest list, to see what has jumped.
    choice: { name: "day", required: false, allows: (value, now) => recentDays(now.getTime(), 1, 3).includes(value) },
  },
  // Topics only. Its sister, getTrends, also lists the people posting, which Darshan does not want.
  "bluesky-topics": json("https://public.api.bsky.app/xrpc/app.bsky.unspecced.getTrendingTopics?limit=25", 10 * MINUTE),
  "mastodon-tags": json("https://mastodon.social/api/v1/trends/tags?limit=20", 10 * MINUTE),
  "mastodon-links": json("https://mastodon.social/api/v1/trends/links?limit=20", 10 * MINUTE),
  "hacker-news": json("https://hn.algolia.com/api/v1/search?tags=front_page&hitsPerPage=30&attributesToRetrieve=title,url,points,num_comments,created_at&attributesToHighlight=none", 5 * MINUTE),
  "meme-templates": json("https://api.imgflip.com/get_memes", 6 * 60 * MINUTE),
  // YouTube has no list of popular Shorts and does not mark them. This asks for the most viewed videos
  // that are short and use the tag. 100 searches a day, so it refreshes slowly.
  "youtube-short": {
    ...json("https://youtube.googleapis.com/youtube/v3/search", 180 * MINUTE),
    urls: (now, country = "") => [`https://youtube.googleapis.com/youtube/v3/search?part=snippet&type=video&q=%23shorts&videoDuration=short&order=viewCount&safeSearch=strict&maxResults=25&regionCode=${country}&publishedAfter=${new Date(Math.floor(now.getTime() / 3_600_000) * 3_600_000 - 48 * 3_600_000).toISOString().replace(".000", "")}`],
    choice: { name: "country", required: true, allows: isTrendCountry },
    key: { secret: "YOUTUBE_API_KEY", header: "X-Goog-Api-Key" },
  },
  // CoinGecko's keyless limit is shared by address, so this refreshes slowly.
  "coin-searches": json("https://api.coingecko.com/api/v3/search/trending", 15 * MINUTE),
};

function candles(minutes: number, maxAgeSeconds: number): Feed {
  return {
    hosts: new Set(["api.kraken.com"]),
    urls: (_now, pair) => {
      const instrument = INSTRUMENTS.find((candidate) => candidate.pair === pair);
      return instrument ? [`${KRAKEN}/OHLC?interval=${minutes}&pair=${instrument.pair}${instrument.token ? "&asset_class=tokenized_asset" : ""}`] : [];
    },
    choice: { name: "pair", required: true, allows: (value) => INSTRUMENTS.some(({ pair }) => pair === value) },
    contentType: "application/json",
    maxAgeSeconds,
  };
}

function worldBank(countries: string, measures: readonly string[], years: number): string {
  return `https://api.worldbank.org/v2/country/${countries}/indicator/${measures.join(";")}?source=2&format=json&per_page=1000&mrv=${years}`;
}

export const headlineList = (slice: string) => `${GDELT}/gdeltv3/gal/${String(BigInt(slice) + 100n)}.gal.json.gz`;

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

import { z } from "zod";
import { checkRows, parseCsv, parseJson, unreadable, type FeedFile } from "./read";

/** One thing on the map or in the news list, with its provenance. */
export interface MapItem {
  id: string;
  title: string;
  /** Missing for headlines, which have no location. */
  at?: { lat: number; lon: number };
  /** Milliseconds. Missing for fixed places and cameras. */
  time?: number;
  /** Drawn larger and listed first. 0 to 3, from the source's own measure. */
  weight: 0 | 1 | 2 | 3;
  /** Drawn in this color instead of the layer's. */
  color?: string;
  facts: [label: string, value: string][];
  /** A page to read more, when the source gives one. */
  link?: string;
  images?: string[];
  sourceName: string;
  sourceUrl: string;
  retrievedAt: string;
  raw: unknown;
}
export interface Parsed {
  items: MapItem[];
  skipped: number;
}

/** "&lt;b&gt;" to "<b>". Enough for the feeds used here. */
const NAMED: Readonly<Record<string, string>> = { lt: "<", gt: ">", quot: '"', apos: "'", amp: "&", nbsp: " " };
export const unescape = (text: string) => text.replace(/&(?:#(\d{1,6})|(\w+));/g, (all, code: string | undefined, name: string | undefined) => (code ? String.fromCodePoint(Math.min(Number(code), 0x10ffff)) : (NAMED[name ?? ""] ?? all)));
/** The text of the first <name> in a piece of simple XML. */
export function xmlText(xml: string, name: string): string | undefined {
  const text = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`).exec(xml)?.[1];
  return text === undefined ? undefined : unescape(text).trim();
}
export const xmlBlocks = (xml: string, name: string) => xml.match(new RegExp(`<${name}[\\s>][\\s\\S]*?</${name}>`, "g")) ?? [];
const plainText = (html: string) => unescape(html.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();

const lat = z.number().min(-90).max(90);
const lon = z.number().min(-180).max(180);
const point = z.object({ type: z.literal("Point"), coordinates: z.tuple([lon, lat]).rest(z.unknown()) });
const area = z.object({ type: z.literal("Polygon"), coordinates: z.array(z.array(z.tuple([lon, lat]).rest(z.unknown())).min(3)).min(1) });
const collection = z.object({ features: z.array(z.unknown()) });
const place = ({ coordinates: [x, y] }: z.infer<typeof point>) => ({ lat: y, lon: x });

/** The middle of an area's outline, for drawing it as one dot. */
function middle({ coordinates: [outline = []] }: z.infer<typeof area>) {
  const [xs, ys] = [outline.map(([x]) => x), outline.map(([, y]) => y)];
  return { lat: (Math.min(...ys) + Math.max(...ys)) / 2, lon: (Math.min(...xs) + Math.max(...xs)) / 2 };
}

/** Only ordinary web links. Anything else in a source's data is ignored. */
export function webLink(value: string | null | undefined): string | undefined {
  const url = value && URL.canParse(value) ? new URL(value) : null;
  return url && (url.protocol === "https:" || url.protocol === "http:") ? url.href : undefined;
}

export const facts = (...pairs: [string, string | number | null | undefined | false][]): [string, string][] =>
  pairs.flatMap(([label, value]) => (value === null || value === undefined || value === "" || value === false ? [] : [[label, String(value)] as [string, string]]));

/** Dates without a zone are UTC in every feed used here. */
export const utc = (text: string) => Date.parse(/(?:Z|[+-]\d\d:?\d\d)$/.test(text) ? text : `${text.replace(" ", "T")}Z`);
const provenance = (sourceName: string, { sourceUrl, retrievedAt }: FeedFile) => ({ sourceName, sourceUrl, retrievedAt });
const withLink = (link: string | undefined) => (link ? { link } : {});

const quake = z.object({
  id: z.string(),
  geometry: point,
  properties: z.object({
    mag: z.number(), place: z.string().nullable(), time: z.number(), url: z.string(), status: z.string(),
    alert: z.string().nullable(), tsunami: z.number(), felt: z.number().nullable(), type: z.string(),
  }),
});
export function parseQuakes(file: FeedFile): Parsed {
  const { rows, skipped } = checkRows(parseJson(file.text, collection).features, quake);
  return {
    skipped,
    items: rows.map((row) => {
      const { mag, place: near, time, url, status, alert, tsunami, felt, type } = row.properties;
      const depth = row.geometry.coordinates[2];
      return {
        id: row.id,
        title: `M ${mag.toFixed(1)} ${type}${near ? `, ${near}` : ""}`,
        at: place(row.geometry),
        time,
        weight: mag >= 7 ? 3 : mag >= 6 ? 2 : mag >= 4.5 ? 1 : 0,
        facts: facts(
          ["Magnitude", mag.toFixed(1)], ["Depth", typeof depth === "number" && `${depth.toFixed(0)} km`], ["Checked by a person", status === "reviewed" ? "Yes" : "Not yet"],
          ["USGS impact alert", alert], ["Tsunami information issued", tsunami === 1 && "Yes"], ["Reports of shaking", felt],
        ),
        ...withLink(webLink(url)),
        ...provenance("USGS", file),
        raw: row,
      };
    }),
  };
}

const natural = z.object({
  geometry: z.object({ type: z.string(), coordinates: z.unknown() }),
  properties: z.object({
    id: z.string(), title: z.string(), closed: z.string().nullable(), date: z.string(),
    magnitudeValue: z.number().nullish(), magnitudeUnit: z.string().nullish(),
    categories: z.array(z.object({ title: z.string() })), sources: z.array(z.object({ id: z.string(), url: z.string() })),
  }),
});
/** EONET repeats an event for each position over time. Only the newest is drawn. */
export function parseNatural(file: FeedFile): Parsed {
  const { rows, skipped } = checkRows(parseJson(file.text, collection).features, natural);
  const newest = new Map<string, { row: z.infer<typeof natural>; at: { lat: number; lon: number }; isArea: boolean; time: number }>();
  let unplaced = 0;
  for (const row of rows) {
    const geometry = z.union([point, area]).safeParse(row.geometry).data;
    const time = utc(row.properties.date);
    if (!geometry || Number.isNaN(time)) {
      unplaced++;
      continue;
    }
    if (time >= (newest.get(row.properties.id)?.time ?? -Infinity)) newest.set(row.properties.id, { row, at: geometry.type === "Point" ? place(geometry) : middle(geometry), isArea: geometry.type === "Polygon", time });
  }
  return {
    skipped: skipped + unplaced,
    items: [...newest.values()].map(({ row, at, isArea, time }) => {
      const { id, title, closed, categories, magnitudeValue, magnitudeUnit, sources } = row.properties;
      const kinds = categories.map((category) => category.title).join(", ");
      return {
        id, title, at, time,
        weight: closed === null && /storm|volcano/i.test(kinds) ? 2 : closed === null ? 1 : 0,
        facts: facts(["Kind", kinds], ["State", closed ? `Closed ${closed.slice(0, 10)}` : "Open"], ["Size", magnitudeValue && `${magnitudeValue} ${magnitudeUnit ?? ""}`.trim()], ["Reported by", sources.map((source) => source.id).join(", ")], ["Drawn at", isArea && "The middle of the affected area"]),
        // EONET writes & as &amp; inside its links.
        ...withLink(webLink(sources[0]?.url.replaceAll("&amp;", "&"))),
        ...provenance("NASA EONET", file),
        raw: row,
      };
    }),
  };
}

const DISASTERS: Readonly<Record<string, string>> = { EQ: "Earthquake", TC: "Tropical cyclone", FL: "Flood", VO: "Volcano", WF: "Wildfire", DR: "Drought", TS: "Tsunami" };
const disaster = z.object({
  geometry: z.object({ type: z.string(), coordinates: z.unknown() }),
  properties: z.object({
    eventtype: z.string(), eventid: z.number(), name: z.string(), alertlevel: z.string(), country: z.string().nullish(),
    fromdate: z.string(), todate: z.string(), url: z.object({ report: z.string() }),
    severitydata: z.object({ severitytext: z.string().nullish() }).nullish(),
  }),
});
export function parseDisasters(file: FeedFile): Parsed {
  const { rows, skipped } = checkRows(parseJson(file.text, collection).features, disaster);
  const seen = new Map<string, MapItem>();
  for (const row of rows) {
    const geometry = point.safeParse(row.geometry);
    // Areas and tracks repeat an event that also has a point.
    if (!geometry.success) continue;
    const { eventtype, eventid, name, alertlevel, country, fromdate, todate, url, severitydata } = row.properties;
    const level = alertlevel.toLowerCase();
    // Small earthquakes are already in the earthquake layer.
    if (eventtype === "EQ" && level === "green") continue;
    const id = `${eventtype}${eventid}`;
    seen.set(id, {
      id, title: name, at: place(geometry.data), time: utc(todate),
      weight: level === "red" ? 3 : level === "orange" ? 2 : 0,
      facts: facts(["Kind", DISASTERS[eventtype] ?? eventtype], ["GDACS alert level", alertlevel], ["Severity", severitydata?.severitytext], ["Country", country], ["Started", fromdate.slice(0, 10)]),
      ...withLink(webLink(url.report)),
      ...provenance("GDACS", file),
      raw: row,
    });
  }
  return { items: [...seen.values()], skipped };
}

const VIOLENCE: Readonly<Record<string, string>> = { 1: "Fighting that involves a state", 2: "Fighting between non-state groups", 3: "Violence against civilians" };
const number = z.string().regex(/^-?\d+(\.\d+)?$/).transform(Number);
// Columns with headlines and quoted text are not read, because they can name private people.
const conflict = z.object({
  id: z.string().min(1), type_of_violence: z.enum(["1", "2", "3"]), code_status: z.string(), side_a: z.string(), side_b: z.string(),
  number_of_sources: z.string(), latitude: number.pipe(lat), longitude: number.pipe(lon), country: z.string(), adm_1: z.string(),
  date_start: z.string(), date_end: z.string(), best: number, low: number, high: number,
});
export function parseConflicts(file: FeedFile): Parsed {
  const { rows, skipped } = checkRows(parseCsv(file.text), conflict);
  return {
    skipped,
    items: rows.map((row) => {
      // UCDP writes XXX and a number while it has not decided who took part.
      const sides = [row.side_a, row.side_b].map((side) => (/^XXX\d*$/.test(side) ? "not identified" : side));
      const [from, to] = [row.date_start.slice(0, 10), row.date_end.slice(0, 10)];
      return {
        id: row.id,
        title: `${VIOLENCE[row.type_of_violence] ?? ""}, ${[row.adm_1, row.country].filter(Boolean).join(", ")}`,
        at: { lat: row.latitude, lon: row.longitude },
        time: utc(row.date_end),
        weight: row.best >= 100 ? 3 : row.best >= 25 ? 2 : row.best >= 5 ? 1 : 0,
        facts: facts(
          ["Sides", sides.join(" and ")], ["Deaths, best estimate", `${row.best} (from ${row.low} to ${row.high})`], ["Date", from === to ? from : `${from} to ${to}`],
          ["News sources used", row.number_of_sources], ["UCDP review state", row.code_status],
        ),
        ...provenance("UCDP Candidate Events", file),
        raw: row,
      };
    }),
  };
}

// Codes: http://data.gdeltproject.org/documentation/CAMEO.Manual.1.1b3.pdf
const FORCE: Readonly<Record<string, string>> = {
  190: "Use of military force", 191: "Blockade or restricted movement", 192: "Territory occupied", 193: "Fighting with small arms",
  194: "Fighting with artillery or tanks", 195: "Air attack", 196: "Ceasefire violation", 200: "Mass violence", 201: "Mass expulsion",
  202: "Mass killing", 203: "Ethnic cleansing", 204: "Use of weapons of mass destruction", 183: "Bombing", 186: "Assassination",
};
// Armed forces, insurgents, rebels, separatists and other armed groups. Leaves out most ordinary crime.
const ARMED = new Set(["MIL", "INS", "REB", "SEP", "UAF"]);
const COLUMN = { id: 0, actor1Types: [12, 13, 14], actor2Types: [22, 23, 24], isRoot: 25, code: 27, mentions: 31, placeType: 51, place: 52, lat: 56, lon: 57, added: 59, url: 60 } as const;
const report = z.object({ id: z.string().min(1), place: z.string().min(1), mentions: z.string(), code: z.string(), lat: number.pipe(lat), lon: number.pipe(lon), added: z.string().regex(/^\d{14}$/), url: z.string() });

export function parseReports(file: FeedFile): Parsed {
  const lines = file.text.split("\n").filter(Boolean).map((line) => line.split("\t"));
  const relevant = lines.filter((cells) => {
    const code = cells[COLUMN.code] ?? "";
    const armed = [...COLUMN.actor1Types, ...COLUMN.actor2Types].some((index) => ARMED.has(cells[index] ?? ""));
    // 0 is no place and 1 a whole country, which would all land on one point in the middle of the country.
    return cells[COLUMN.isRoot] === "1" && Number(cells[COLUMN.placeType]) > 1 && FORCE[code] !== undefined && armed;
  });
  if (lines.length > 0 && lines.every((cells) => cells.length !== 61)) throw unreadable();
  const { rows, skipped } = checkRows(
    relevant.map((cells) => ({
      id: cells[COLUMN.id], place: cells[COLUMN.place], mentions: cells[COLUMN.mentions], code: cells[COLUMN.code],
      lat: cells[COLUMN.lat], lon: cells[COLUMN.lon], added: cells[COLUMN.added], url: cells[COLUMN.url]?.trim(),
    })),
    report,
  );
  // One article often gives several events for one place.
  const unique = new Map<string, MapItem>();
  for (const row of rows) {
    const link = webLink(row.url);
    if (!link) continue;
    const key = `${link} ${row.place}`;
    if (unique.has(key)) continue;
    const a = row.added;
    unique.set(key, {
      id: row.id,
      title: `${FORCE[row.code] ?? ""} reported, ${[...new Set(row.place.split(", "))].join(", ")}`,
      at: { lat: row.lat, lon: row.lon },
      time: Date.UTC(Number(a.slice(0, 4)), Number(a.slice(4, 6)) - 1, Number(a.slice(6, 8)), Number(a.slice(8, 10)), Number(a.slice(10, 12))),
      weight: Number(row.mentions) >= 20 ? 2 : 1,
      facts: facts(["Published by", new URL(link).hostname.replace(/^www\./, "")], ["Mentions", row.mentions], ["Reliability", "Read from a news article by software. Not checked by a person"]),
      link,
      ...provenance("GDELT", file),
      raw: row,
    });
  }
  return { items: [...unique.values()], skipped };
}

const headline = z.object({ date: z.string(), url: z.string(), title: z.string().min(1), outletName: z.string().nullish(), domain: z.string().nullish(), lang: z.string().nullish() });
const WORLD_NEWS = /\b(airstrikes?|air strikes?|missiles?|drones?|troops|military|army|navy|naval|warships?|ceasefire|truce|invasion|insurgents?|militants?|rebels?|coup|sanctions?|embargo|nuclear|nato|united nations|security council|border|refugees|evacuat\w+|earthquake|cyclone|hurricane|typhoon|floods?|volcano|wildfires?|outbreak|cyberattacks?|ransomware|blackout|pipeline|tanker|strait|shelling|bombing|explosions?|hostages?)\b/i;
/** English headlines about security, disasters and world affairs. The filter is a word list, so it misses some and lets others in. */
export function parseHeadlines(file: FeedFile): Parsed {
  const parsed = file.text.split("\n").filter(Boolean).map((line): unknown => {
    try {
      return JSON.parse(line);
    } catch {
      return undefined;
    }
  });
  const { rows, skipped } = checkRows(parsed, headline);
  const unique = new Map<string, MapItem>();
  for (const row of rows) {
    const link = webLink(row.url);
    const title = row.title.trim().slice(0, 240);
    const key = title.toLowerCase().replace(/\W+/g, " ").slice(0, 60);
    if (!link || row.lang !== "en" || !WORLD_NEWS.test(title) || unique.has(key)) continue;
    const time = utc(row.date);
    const wrong = time > Date.parse(file.retrievedAt) + 15 * 60_000;
    // Some sites put a sentence where their name should be.
    const name = row.outletName?.trim();
    const outlet = name && name.length <= 40 ? name : (row.domain ?? new URL(link).hostname);
    unique.set(key, {
      // Some sites date their pages wrongly. A time still to come says nothing about when it was published.
      id: link, title, ...(wrong ? {} : { time }), weight: 0, link,
      facts: facts(["Published by", outlet], ["Time", wrong && `The source gives ${row.date}, which had not happened yet`]),
      ...provenance("GDELT", file),
      raw: { date: row.date, url: row.url, title: row.title, outletName: row.outletName },
    });
  }
  return { items: [...unique.values()], skipped };
}

const aircraft = z.object({ hex: z.string(), flight: z.string().nullish(), t: z.string().nullish(), alt_baro: z.union([z.number(), z.string()]).nullish(), gs: z.number().nullish(), track: z.number().nullish(), lat, lon, seen_pos: z.number().nullish() });
export function parseAircraft(file: FeedFile): Parsed {
  const { ac, now } = parseJson(file.text, z.object({ ac: z.array(z.unknown()), now: z.number() }));
  // Aircraft without a position are normal in this feed, not damaged rows.
  const placed = ac.filter((row) => typeof row === "object" && row !== null && "lat" in row);
  const { rows, skipped } = checkRows(placed, aircraft);
  return {
    skipped,
    items: rows.map((row) => ({
      id: row.hex,
      title: `${row.flight?.trim() || "No callsign"}${row.t ? `, ${row.t}` : ""}`,
      at: { lat: row.lat, lon: row.lon },
      time: now - (row.seen_pos ?? 0) * 1_000,
      weight: 0,
      facts: facts(["Aircraft type", row.t], ["Altitude", typeof row.alt_baro === "number" ? `${row.alt_baro.toLocaleString("en")} ft` : row.alt_baro], ["Ground speed", row.gs && `${Math.round(row.gs)} kn`], ["Heading", row.track && `${Math.round(row.track)}°`], ["Aircraft address", row.hex]),
      ...provenance("adsb.lol", file),
      raw: row,
    })),
  };
}

const ship = z.object({ mmsi: z.number(), geometry: point, properties: z.object({ sog: z.number(), timestampExternal: z.number() }) });
const shipDetails = z.object({ mmsi: z.number(), name: z.string().nullish(), destination: z.string().nullish(), shipType: z.number(), imo: z.number().nullish() });
/** AIS type codes for working vessels. Sailing, pleasure, fishing and unknown boats can be one person's, so they are left out. */
export function shipKind(type: number): string | null {
  if (type === 35) return "Military";
  if (type >= 40 && type <= 49) return "High-speed craft";
  const service: Readonly<Record<number, string>> = { 50: "Pilot vessel", 51: "Search and rescue", 52: "Tug", 53: "Port tender", 55: "Law enforcement" };
  if (service[type]) return service[type];
  if (type >= 60 && type <= 69) return "Passenger";
  if (type >= 70 && type <= 79) return "Cargo";
  if (type >= 80 && type <= 89) return "Tanker";
  return null;
}
export function parseShips(file: FeedFile, detailsFile: FeedFile): Parsed {
  const positions = checkRows(parseJson(file.text, collection).features, ship);
  const details = new Map(checkRows(parseJson(detailsFile.text, z.array(z.unknown())), shipDetails).rows.map((row) => [row.mmsi, row]));
  return {
    skipped: positions.skipped,
    items: positions.rows.flatMap((row): MapItem[] => {
      const info = details.get(row.mmsi);
      const kind = info ? shipKind(info.shipType) : null;
      if (!info || !kind) return [];
      return [{
        id: String(row.mmsi),
        title: `${info.name?.trim() || "No name"}, ${kind.toLowerCase()}`,
        at: place(row.geometry),
        time: row.properties.timestampExternal,
        weight: 0,
        facts: facts(["Kind", kind], ["Speed", `${row.properties.sog} kn`], ["Reported destination", info.destination?.trim()], ["MMSI", row.mmsi], ["IMO", info.imo]),
        ...provenance("Fintraffic", file),
        raw: { position: row, details: info },
      }];
    }),
  };
}

const finnishCamera = z.object({ id: z.string(), geometry: point, properties: z.object({ name: z.string(), presets: z.array(z.object({ id: z.string().regex(/^C\d{7}$/), inCollection: z.boolean() })) }) });
export function parseFinnishCameras(file: FeedFile): Parsed {
  const { rows, skipped } = checkRows(parseJson(file.text, collection).features, finnishCamera);
  return {
    skipped,
    items: rows.flatMap((row): MapItem[] => {
      const images = row.properties.presets.filter((preset) => preset.inCollection).slice(0, 4).map(({ id }) => `https://weathercam.digitraffic.fi/${id}.jpg`);
      if (images.length === 0) return [];
      return [{ id: row.id, title: `Road camera ${row.properties.name.replaceAll("_", " ")}, Finland`, at: place(row.geometry), weight: 0, facts: [], images, ...provenance("Fintraffic", file), raw: row }];
    }),
  };
}

const londonCamera = z.object({ id: z.string(), commonName: z.string(), lat, lon, additionalProperties: z.array(z.object({ key: z.string(), value: z.string() })) });
const LONDON_IMAGES = "https://s3-eu-west-1.amazonaws.com/jamcams.tfl.gov.uk/";
export function parseLondonCameras(file: FeedFile): Parsed {
  const { rows, skipped } = checkRows(parseJson(file.text, z.array(z.unknown())), londonCamera);
  return {
    skipped,
    items: rows.flatMap((row): MapItem[] => {
      const value = (key: string) => row.additionalProperties.find((property) => property.key === key)?.value;
      const image = value("imageUrl");
      if (value("available") !== "true" || !image?.startsWith(LONDON_IMAGES)) return [];
      return [{ id: row.id, title: `Road camera ${row.commonName}, London`, at: { lat: row.lat, lon: row.lon }, weight: 0, facts: facts(["View", value("view")]), images: [image], ...provenance("Transport for London", file), raw: row }];
    }),
  };
}

const singaporeCamera = z.object({ camera_id: z.string(), image: z.string().startsWith("https://images.data.gov.sg/"), timestamp: z.string(), location: z.object({ latitude: lat, longitude: lon }) });
export function parseSingaporeCameras(file: FeedFile): Parsed {
  const { items } = parseJson(file.text, z.object({ items: z.array(z.object({ cameras: z.array(z.unknown()).optional() })) }));
  const { rows, skipped } = checkRows(items.flatMap((item) => item.cameras ?? []), singaporeCamera);
  return {
    skipped,
    items: rows.map((row) => ({
      id: row.camera_id, title: `Road camera ${row.camera_id}, Singapore`, at: { lat: row.location.latitude, lon: row.location.longitude }, weight: 0 as const,
      facts: facts(["Picture taken", row.timestamp]), images: [row.image], ...provenance("Land Transport Authority, data.gov.sg", file), raw: row,
    })),
  };
}

const sitesFile = z.object({ countries: z.record(z.string(), z.tuple([lat, lon])), source: z.string(), retrievedAt: z.string(), nuclear: z.array(z.unknown()), bases: z.array(z.unknown()), spaceports: z.array(z.unknown()), waterways: z.array(z.unknown()) });
export type SiteKind = "nuclear" | "bases" | "spaceports" | "waterways";
export function parseSites(file: FeedFile, kind: SiteKind): Parsed {
  const sites = parseJson(file.text, sitesFile);
  const { rows, skipped } = checkRows(sites[kind], z.tuple([z.string().regex(/^Q\d+$/), z.string(), lat, lon]));
  return {
    skipped,
    items: rows.map(([id, title, y, x]) => {
      const link = `https://www.wikidata.org/wiki/${id}`;
      return { id, title, at: { lat: y, lon: x }, weight: 0 as const, facts: facts(["Reliability", "From Wikidata, which anyone can edit. May be out of date"]), link, sourceName: "Wikidata", sourceUrl: link, retrievedAt: sites.retrievedAt, raw: { id, label: title, latitude: y, longitude: x } };
    }),
  };
}

const warning = z.object({
  geometry: z.object({ type: z.string(), coordinates: z.unknown() }).nullable(),
  properties: z.object({
    id: z.string(), event: z.string(), areaDesc: z.string(), severity: z.string(), certainty: z.string(), urgency: z.string(),
    sent: z.string(), expires: z.string(), ends: z.string().nullable(), senderName: z.string(), headline: z.string().nullable(),
  }),
});
/** Weather warnings. Those for whole counties have no outline, so they are listed but not drawn. */
export function parseWeather(file: FeedFile): Parsed {
  const { rows, skipped } = checkRows(parseJson(file.text, collection).features, warning);
  return {
    skipped,
    items: rows.map((row) => {
      const { id, event, areaDesc, severity, certainty, urgency, sent, expires, ends, senderName, headline } = row.properties;
      const outline = area.safeParse(row.geometry).data;
      return {
        id, title: `${event}, ${areaDesc.split("; ")[0] ?? areaDesc}`,
        ...(outline ? { at: middle(outline) } : {}),
        time: utc(sent), weight: severity === "Extreme" ? 2 : 1,
        facts: facts(["Severity", severity], ["Certainty", certainty], ["Urgency", urgency], ["Until", (ends ?? expires).slice(0, 16).replace("T", " ")], ["Issued by", senderName], ["Area", areaDesc.slice(0, 400)], ["Summary", headline]),
        link: `https://api.weather.gov/alerts/${encodeURIComponent(id)}`,
        ...provenance("US National Weather Service", file),
        raw: row,
      };
    }),
  };
}

const volcano = z.object({ id: z.string().regex(/#vn_\d+$/), title: z.string().min(1), text: z.string(), time: z.number(), point: z.string().regex(/^-?[\d.]+ -?[\d.]+$/) });
export function parseVolcanoes(file: FeedFile): Parsed {
  if (!file.text.includes("<rss")) throw unreadable();
  const { rows, skipped } = checkRows(
    xmlBlocks(file.text, "item").map((item) => ({
      id: xmlText(item, "guid"), title: xmlText(item, "title"), text: plainText(xmlText(item, "description") ?? ""),
      time: Date.parse(xmlText(item, "pubDate") ?? ""), point: xmlText(item, "georss:point"),
    })),
    volcano,
  );
  return {
    skipped,
    items: rows.map((row) => {
      const [y = 0, x = 0] = row.point.split(" ").map(Number);
      // "Kanlaon (Philippines) - Report for 24 December-30 December 2026 - New Unrest"
      const [name = row.title, period, kind] = row.title.split(" - ");
      return {
        id: row.id, title: `${name}${kind ? `, ${kind.toLowerCase()}` : ""}`, at: { lat: y, lon: x }, time: row.time,
        weight: /new/i.test(kind ?? "") ? 2 : 1,
        facts: facts(["Period", period?.replace(/^Report for /, "")], ["Report", row.text.slice(0, 700)]),
        link: row.id, ...provenance("Smithsonian and USGS", file), raw: row,
      };
    }),
  };
}

const SIGNALS: Readonly<Record<string, string>> = { bgp: "Networks visible in global routing", "ping-slash24": "Networks answering probes", "merit-nt": "Background traffic", "gtr-norm": "Google traffic" };
const signal = z.object({ datasource: z.string(), entity: z.object({ code: z.string(), name: z.string() }), time: z.number(), level: z.string(), value: z.number().nullable(), historyValue: z.number().nullable() });
/**
 * IODA writes an alert when a country's signal drops and another when it returns. The newest one
 * for each signal says how it is now. Very small signals jump around by chance, so they are left out.
 */
export function parseInternet(file: FeedFile, sites: FeedFile): Parsed {
  const { data } = parseJson(file.text, z.object({ data: z.array(z.unknown()) }));
  const { countries } = parseJson(sites.text, sitesFile);
  const { rows, skipped } = checkRows(data, signal);
  const newest = new Map<string, z.infer<typeof signal>>();
  for (const row of rows) {
    const key = `${row.entity.code} ${row.datasource}`;
    if (row.time >= (newest.get(key)?.time ?? 0)) newest.set(key, row);
  }
  return {
    skipped,
    items: [...newest].flatMap(([id, row]): MapItem[] => {
      if (row.level === "normal" || row.value === null || !row.historyValue || row.historyValue < 100) return [];
      const drop = 1 - row.value / row.historyValue;
      if (drop <= 0) return [];
      const at = countries[row.entity.code];
      const percent = `${(drop * 100).toFixed(drop < 0.1 ? 1 : 0)}%`;
      return [{
        id, title: `${row.entity.name}, ${percent} below normal`, ...(at ? { at: { lat: at[0], lon: at[1] } } : {}), time: row.time * 1_000,
        weight: drop >= 0.5 ? 3 : drop >= 0.2 ? 2 : drop >= 0.05 ? 1 : 0,
        facts: facts(["Signal", SIGNALS[row.datasource] ?? row.datasource], ["Drop", percent], ["Now and normal", `${row.value.toLocaleString("en")} and ${row.historyValue.toLocaleString("en")}`], ["Drawn at", at && "The middle of the country"]),
        link: `https://ioda.inetintel.cc.gatech.edu/country/${encodeURIComponent(row.entity.code)}`,
        ...provenance("IODA, Georgia Tech", file), raw: row,
      }];
    }),
  };
}

const launch = z.object({
  id: z.string(), name: z.string(), net: z.string(), slug: z.string(), status: z.object({ name: z.string() }), net_precision: z.object({ name: z.string() }).nullable(),
  launch_service_provider: z.object({ name: z.string() }).nullable(),
  pad: z.object({ name: z.string(), latitude: lat.nullable(), longitude: lon.nullable(), location: z.object({ name: z.string() }) }),
});
export function parseLaunches(file: FeedFile): Parsed {
  const { rows, skipped } = checkRows(parseJson(file.text, z.object({ results: z.array(z.unknown()) })).results, launch);
  return {
    skipped,
    items: rows.map((row) => ({
      id: row.id, title: row.name, weight: 0 as const,
      ...(row.pad.latitude !== null && row.pad.longitude !== null ? { at: { lat: row.pad.latitude, lon: row.pad.longitude } } : {}),
      facts: facts(["Planned for", `${row.net.slice(0, 16).replace("T", " ")} UTC`], ["Time is known to the", row.net_precision?.name.toLowerCase()], ["Status", row.status.name], ["Operator", row.launch_service_provider?.name], ["Pad", `${row.pad.name}, ${row.pad.location.name}`]),
      ...provenance("The Space Devs", file), raw: row,
    })),
  };
}

/** Joins points within about 25 km, by the cell each falls in and the cells around it. */
const CELL = 0.25;
const cell = (value: number) => Math.floor(value / CELL);
/**
 * Fires seen by satellite, kept only where UCDP recorded fighting nearby. Elsewhere, and often here too,
 * they are farm and bush fires.
 */
export function parseHeat(file: FeedFile, conflicts: FeedFile): Parsed {
  const near = new Set<string>();
  for (const { at } of parseConflicts(conflicts).items) {
    if (at) for (const y of [-1, 0, 1]) for (const x of [-1, 0, 1]) near.add(`${cell(at.lat) + y} ${cell(at.lon) + x}`);
  }
  // Tens of thousands of simple rows, so only those that are near are checked in full.
  const [header = "", ...lines] = file.text.trim().split(/\r?\n/);
  const names = header.split(",");
  const [latAt, lonAt] = [names.indexOf("latitude"), names.indexOf("longitude")];
  if (latAt < 0 || lonAt < 0) throw unreadable();
  const kept = lines.map((line) => line.split(",")).filter((cells) => near.has(`${cell(Number(cells[latAt]))} ${cell(Number(cells[lonAt]))}`));
  const { rows, skipped } = checkRows(kept.map((cells) => Object.fromEntries(names.map((name, index) => [name, cells[index]]))), heat);
  return {
    skipped,
    items: rows.filter(({ confidence }) => confidence !== "low").map((row) => ({
      id: `${row.latitude} ${row.longitude} ${row.acq_date} ${row.acq_time}`,
      title: `Heat seen from space, ${row.frp.toFixed(0)} megawatts`,
      at: { lat: row.latitude, lon: row.longitude },
      time: utc(`${row.acq_date}T${row.acq_time.padStart(4, "0").replace(/(..)(..)/, "$1:$2")}:00`),
      weight: row.frp >= 100 ? 3 : row.frp >= 30 ? 2 : row.frp >= 10 ? 1 : 0,
      facts: facts(["What it could be", "A strike, but also a farm or bush fire, a gas flare or a factory"], ["Power", `${row.frp} MW`], ["NASA confidence", row.confidence], ["Seen", row.daynight === "N" ? "At night" : "By day"], ["Why it is here", "UCDP recorded fighting within about 25 km in its newest release"]),
      ...provenance("NASA FIRMS", file),
      raw: row,
    })),
  };
}
const heat = z.object({
  latitude: z.coerce.number().pipe(lat), longitude: z.coerce.number().pipe(lon), acq_date: z.string().regex(/^\d{4}-\d\d-\d\d$/), acq_time: z.string().regex(/^\d{1,4}$/),
  satellite: z.string(), confidence: z.enum(["low", "nominal", "high"]), frp: z.coerce.number(), daynight: z.string(),
});

const people = z.union([z.number(), z.string().regex(/^(?:\d+|-)$/).transform((text) => (text === "-" ? 0 : Number(text)))]);
const displaced = z.object({ year: z.number(), coo_iso: z.string(), coo_name: z.string(), refugees: people, asylum_seekers: people, idps: people, oip: people });
const pages = z.object({ items: z.array(z.unknown()) });
/** Totals for each country people fled from or within. Counts only, never individuals. */
export function parseDisplaced(file: FeedFile, countries: FeedFile, sites: FeedFile): Parsed {
  const { rows, skipped } = checkRows(parseJson(file.text, pages).items, displaced);
  const codes = new Map(checkRows(parseJson(countries.text, pages).items, z.object({ iso: z.string().nullable(), iso2: z.string().nullable() })).rows.map(({ iso, iso2 }) => [iso, iso2]));
  const middles = parseJson(sites.text, sitesFile).countries;
  const count = (row: z.infer<typeof displaced>) => row.refugees + row.asylum_seekers + row.idps + row.oip;
  const year = Math.max(...rows.filter((row) => count(row) > 0).map((row) => row.year));
  return {
    skipped,
    items: rows.filter((row) => row.year === year && count(row) >= 10_000).sort((a, b) => count(b) - count(a)).map((row) => {
      const at = middles[codes.get(row.coo_iso) ?? ""];
      const total = count(row);
      return {
        id: row.coo_iso, title: `${row.coo_name}, ${total.toLocaleString("en")} people displaced`, ...(at ? { at: { lat: at[0], lon: at[1] } } : {}),
        weight: total >= 5_000_000 ? 3 : total >= 1_000_000 ? 2 : total >= 200_000 ? 1 : 0,
        facts: facts(
          ["Moved within the country", row.idps.toLocaleString("en")], ["Refugees abroad", row.refugees.toLocaleString("en")], ["Asylum seekers abroad", row.asylum_seekers.toLocaleString("en")],
          ["Others needing protection", row.oip > 0 && row.oip.toLocaleString("en")], ["Year of the figures", row.year], ["Drawn at", at && "The middle of the country"],
        ),
        link: "https://www.unhcr.org/refugee-statistics/", ...provenance("UNHCR", file), raw: row,
      };
    }),
  };
}

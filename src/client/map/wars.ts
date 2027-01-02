import { z } from "zod";
import { facts, type MapItem } from "./parse";
import { parseJson, unreadable, type FeedFile } from "./read";
import { outlineAreas, type Front, type Patch } from "./fronts";

export interface Side {
  name: string;
  /** The color of this side's marks on Wikipedia's map. Some maps use two names for one side. */
  marks: readonly string[];
  /** Sides with the same letter do not fight each other, so no front is drawn between them. */
  camp: string;
}
export interface War {
  id: string;
  name: string;
  /** Wikipedia's map pages. Later ones add to earlier ones. */
  pages: readonly string[];
  at: { lat: number; lon: number; zoom: number };
  sides: readonly Side[];
  /** False where control is mixed without a front, so a line would mislead. */
  front?: false;
}

const page = (name: string) => `Module:${name} detailed map`;
const side = (name: string, camp: string, ...marks: string[]): Side => ({ name, camp, marks });

/** The names of the sides are from the legend of each map. Read on 31 December 2026. */
export const WARS: readonly War[] = [
  {
    id: "ukraine", name: "Ukraine", at: { lat: 48.2, lon: 36.2, zoom: 5.6 }, pages: ["Module:Russo-Ukrainian war overview map", page("Russo-Ukrainian war")],
    sides: [side("Ukraine", "a", "blue"), side("Russia", "b", "red")],
  },
  {
    id: "sudan", name: "Sudan", at: { lat: 13.6, lon: 29.6, zoom: 5 }, pages: [page("2023 Sudanese Clashes")],
    sides: [
      side("Sudanese Armed Forces", "a", "red"), side("Rapid Support Forces", "b", "blue"), side("SPLM–North (al-Hilu)", "b", "yellow"), side("Rapid Support Forces and SPLM–North", "b", "orange"),
      side("Sudan Liberation Movement (al-Nur)", "c", "purple"), side("South Sudan People’s Defence Forces", "d", "teal"),
    ],
  },
  {
    id: "myanmar", name: "Myanmar", at: { lat: 21, lon: 96.2, zoom: 5.2 }, pages: [page("Myanmar Civil War")],
    sides: [
      side("Junta", "a", "red"), side("Junta allies", "a", "deeppink", "lightgrey", "teal"),
      side("People’s Defence Force", "b", "0d0", "lime"), side("Kachin Independence Organisation", "b", "blue"), side("Chin groups", "b", "magenta", "orange"), side("Karen National Union", "b", "black"), side("Karenni rebels", "b", "cyan"),
      side("Arakan Army", "b", "green"), side("MNDAA", "b", "grey"), side("Ta’ang National Liberation Army", "b", "yellow"), side("Neutral groups", "c", "purple", "darkslategray", "ochre", "coral"),
    ],
  },
  {
    id: "israel", name: "Israel and Palestine", at: { lat: 31.7, lon: 34.9, zoom: 7.6 }, front: false, pages: [page("Israeli-Palestinian conflict")],
    sides: [
      side("Israel", "a", "blue"), side("Palestinian Authority", "b", "0d0"), side("Hamas", "c", "lime"), side("Popular Forces (Gaza)", "a", "yellow"), side("Hezbollah", "d", "red"),
      side("Lebanese locals", "e", "purple"), side("Lebanese Armed Forces", "e", "grey"), side("Syria", "f", "darkred"), side("Jordan", "g", "teal"),
    ],
  },
  {
    id: "lebanon", name: "Lebanon", at: { lat: 33.75, lon: 35.75, zoom: 7.6 }, front: false, pages: [page("Lebanese insurgency")],
    sides: [side("Lebanese government", "a", "grey"), side("Hezbollah and allies", "b", "red"), side("Israel", "c", "blue"), side("Lebanese locals", "a", "purple"), side("Syria", "d", "darkred")],
  },
  {
    id: "syria", name: "Syria", at: { lat: 34.9, lon: 38.4, zoom: 6.1 }, pages: [page("Syrian Civil War")],
    sides: [
      side("Syrian transitional government and Turkey", "a", "grey"), side("Former SDF, now in the Syrian army", "a", "yellow"), side("Russia", "a", "red"),
      side("Druze militias", "b", "lime"), side("Israel", "c", "blue"), side("Islamic State", "d", "black"),
    ],
  },
  {
    id: "yemen", name: "Yemen", at: { lat: 15.3, lon: 46, zoom: 5.9 }, pages: [page("Yemeni Civil War")],
    sides: [side("Recognized government and coalition", "a", "red"), side("Houthis and allies", "b", "0d0", "lime"), side("Al-Qaeda and other jihadists", "c", "grey"), side("Islamic State", "d", "black"), side("Tribal forces", "e", "blue")],
  },
  {
    id: "somalia", name: "Somalia", at: { lat: 5.2, lon: 45.8, zoom: 5 }, pages: [page("Somali Civil War")],
    sides: [
      side("Government and allies", "a", "red"), side("Jubaland", "a", "green"), side("Puntland", "a", "purple"), side("Al-Shabaab", "b", "grey"), side("Somaliland", "c", "yellow"), side("Islamic State", "d", "black"), side("Local forces", "a", "blue"),
    ],
  },
  {
    id: "mali", name: "Mali and neighbors", at: { lat: 15.6, lon: -2, zoom: 4.8 }, pages: [page("Mali War")],
    sides: [side("Governments of Mali, Burkina Faso and Niger", "a", "red"), side("Plateforme militias", "a", "yellow"), side("Azawad Liberation Front", "b", "0d0", "lime"), side("JNIM", "b", "grey"), side("Islamic State in the Sahel", "c", "black"), side("Not named in the legend", "d", "green")],
  },
  {
    id: "ethiopia", name: "Ethiopia", at: { lat: 10.6, lon: 38.8, zoom: 5.3 }, pages: [page("Ethiopian wars and insurgencies")],
    sides: [
      side("Ethiopian army or Tigray Peace Force", "a", "red"), side("Fano", "b", "grey"), side("Eritrea", "c", "blue"), side("Tigray Defense Forces", "d", "0d0", "lime", "green"), side("Oromo Liberation Army", "e", "yellow"), side("Benishangul or Gumuz militias", "f", "black"),
    ],
  },
  {
    id: "car", name: "Central African Republic", at: { lat: 6.7, lon: 20.6, zoom: 5.3 }, pages: [page("Central African Republic Civil War")],
    sides: [
      side("Government and allies", "a", "red"), side("UPC", "b", "0d0", "lime"), side("PRNC", "b", "cyan"), side("FPRC", "b", "green"), side("MPC", "b", "grey"), side("Anti-balaka", "b", "yellow"), side("3R", "b", "blue"),
      side("Lord’s Resistance Army", "c", "black"), side("Misseriya Arabs", "d", "orange"),
    ],
  },
  {
    id: "nigeria", name: "Northeast Nigeria", at: { lat: 11.8, lon: 12.8, zoom: 6.2 }, pages: [page("Nigerian insurgency")],
    sides: [side("Nigerian government", "a", "red"), side("Islamic State’s West Africa Province", "b", "black"), side("Indigenous People of Biafra", "c", "orange"), side("Niger Delta militants", "d", "lime"), side("Armed gangs", "e", "green", "teal")],
  },
  {
    id: "mozambique", name: "Northern Mozambique", at: { lat: -12, lon: 39.5, zoom: 6 }, pages: [page("Insurgency in Mozambique")],
    sides: [side("Mozambique’s army and allies", "a", "red"), side("Islamist militants", "b", "black")],
  },
  {
    id: "libya", name: "Libya", at: { lat: 28.5, lon: 17.5, zoom: 4.9 }, pages: [page("Libyan Civil War")],
    sides: [side("Tobruk government and allies", "a", "red"), side("Tripoli government and allies", "b", "0d0", "lime", "green"), side("Tribal forces", "c", "blue"), side("Islamic State", "d", "black")],
  },
];
export const WAR_PAGES = [...new Set(WARS.flatMap(({ pages }) => pages))];

/** Close to the colors on Wikipedia, so the two maps can be compared. */
const COLORS: Readonly<Record<string, string>> = {
  red: "#f0524d", blue: "#4a90ff", yellow: "#f2d43d", orange: "#ff9b3d", purple: "#b06cff", teal: "#2fb3a6", lime: "#5fdc4f", "0d0": "#38b838", green: "#2f8f4e", grey: "#a3a9ad", black: "#5b5f66",
  cyan: "#4fd8f0", magenta: "#f060d0", deeppink: "#ff5fa2", lightgrey: "#d5d9dc", darkred: "#a3303a", darkslategray: "#5f7f80", ochre: "#c98a2b", coral: "#ff8a70",
};
export const CONTESTED = "#fff3d6";
const UNKNOWN = "#8a8f93";
export const sideColor = ({ marks }: Side) => COLORS[marks[0] ?? ""] ?? CONTESTED;

/** What a mark's picture means. Bases, oil fields, hills and dams are left out. */
type Mark = { kind: "held" | "contested" | "shared" | "surrounded" | "pressed"; colors: string[] };
export function readMark(picture: string): Mark | null {
  const name = picture.trim().toLowerCase().replaceAll("_", " ").replace(/\.\w+$/, "");
  const colors = (text: string) => text.split(/[-+]/).map(color).filter((value) => value !== "");
  const dot = /^(?:location dot|dot|map-dot-)\s*(.+)$/.exec(name)?.[1];
  // "red-blue" is shared, but "grey-68a" is one color and its code.
  if (dot) return /^[a-z]+-[a-z]+$/.test(dot) ? { kind: "shared", colors: colors(dot) } : { kind: "held", colors: [color(dot)] };
  const moving = /^80x80-(.+)-anim$/.exec(name)?.[1];
  if (moving) return { kind: "contested", colors: colors(moving) };
  if (name === "blue-lime-green-square-anim") return { kind: "contested", colors: ["blue", "0d0"] };
  const mixed = /^map-ctl[23]-(.+)$/.exec(name)?.[1];
  if (mixed) return { kind: "shared", colors: colors(mixed) };
  const ring = /^map-(circle|arc[nesw]{2})-(\w+)$/.exec(name);
  return ring ? { kind: ring[1] === "circle" ? "surrounded" : "pressed", colors: [color(ring[2] ?? "")] } : null;
}
function color(text: string): string {
  if (/0d0/.test(text)) return "0d0";
  if (text === "green ff4") return "lime";
  return text.replace(/[\s-](?:ff4|68a)$/, "").replace(/^bright-|^bright$/, "").replace("ochre200", "ochre").replace(/^dark red$/, "darkred").trim();
}

const answer = z.object({
  query: z.object({
    pages: z.array(z.object({
      title: z.string(), missing: z.boolean().optional(),
      revisions: z.array(z.object({ revid: z.int(), timestamp: z.string(), slots: z.object({ main: z.object({ content: z.string() }) }) })).optional(),
    })),
  }),
});

interface Town {
  name: string;
  lat: number;
  lon: number;
  size: number;
  mark: Mark;
  pressure: Mark[];
  article: string | undefined;
}
export interface WarState {
  war: War;
  /** When someone last changed Wikipedia's map. */
  edited: string;
  items: MapItem[];
  counts: { side: Side; towns: number }[];
  contested: number;
  /** The version that was read of each page, to compare with later. */
  revisions: Record<string, number>;
  /** Each town's name and what its mark says, by the id of its item. */
  towns: ReadonlyMap<string, { name: string; status: string }>;
  patches: Patch[];
  fronts: Front[];
}

/** The fields of one mark in Wikipedia's Lua tables: { lat = "1.5", mark = mk.rus, … }. */
function fields(entry: string): Record<string, string> {
  return Object.fromEntries([...entry.matchAll(/(\w+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([\w.+-]+))/g)].map(([, name = "", double, single, bare]) => [name, double ?? single ?? bare ?? ""]));
}
/** "[[Kurchatov, Russia|Kurchatov]]" to "Kurchatov". */
const linkText = (text: string) => text.replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, "$1").replace(/<[^>]*>|'''?/g, "").trim();
const linkTarget = (text: string) => /\[\[([^\]|]*)/.exec(text)?.[1];

function readTowns(source: string, short: Readonly<Record<string, string>>): { towns: Town[]; skipped: number } {
  const code = source.replace(/--\[\[[\s\S]*?\]\]/g, "").replace(/^\s*--.*$/gm, "");
  const towns = new Map<string, Town>();
  const rings: { lat: number; lon: number; mark: Mark }[] = [];
  let skipped = 0;
  for (const [, entry = ""] of code.matchAll(/\{([^{}]*\blat\s*=[^{}]*)\}/g)) {
    const { lat: north, long: east, mark: picture = "", marksize = "", label = "", link } = fields(entry);
    const mark = readMark(picture.startsWith("mk.") ? (short[picture.slice(3)] ?? "") : picture);
    if (!mark) continue;
    const [lat, lon] = [Number(north), Number(east)];
    if (!north || !east || !(Math.abs(lat) <= 90) || !(Math.abs(lon) <= 180)) {
      skipped++;
      continue;
    }
    if (mark.kind === "surrounded" || mark.kind === "pressed") rings.push({ lat, lon, mark });
    else {
      const name = linkText(label) || (link ?? "").split("#").at(-1)?.trim() || "Unnamed place";
      towns.set(`${lat} ${lon}`, { name, lat, lon, size: Number(marksize) || 6, mark, pressure: [], article: linkTarget(label) ?? link });
    }
  }
  for (const { lat, lon, mark } of rings) towns.get(`${lat} ${lon}`)?.pressure.push(mark);
  return { towns: [...towns.values()], skipped };
}

export function parseWars(file: FeedFile): { wars: WarState[]; missing: string[]; skipped: number } {
  const pages = new Map(parseJson(file.text, answer).query.pages.map((entry) => [entry.title, entry.revisions?.[0]]));
  // Ukraine's pages name their pictures once and then use short names.
  const short = Object.fromEntries([...(pages.get(WARS[0]?.pages[0] ?? "")?.slots.main.content ?? "").matchAll(/^\s*(\w+)\s*=\s*"([^"]+\.(?:svg|gif|png))"/gm)].map(([, name = "", picture = ""]) => [name, picture]));
  const missing: string[] = [];
  let skipped = 0;
  const wars = WARS.flatMap((war): WarState[] => {
    const revisions = war.pages.flatMap((title) => pages.get(title) ?? []);
    const newest = [...revisions].sort((a, b) => b.timestamp.localeCompare(a.timestamp))[0];
    const read = readTowns(revisions.map(({ slots }) => slots.main.content).join("\n"), short);
    skipped += read.skipped;
    if (!newest || revisions.length < war.pages.length || read.towns.length === 0) {
      missing.push(war.name);
      return [];
    }
    const find = (mark: string) => war.sides.find(({ marks }) => marks.includes(mark));
    const names = (mark: Mark) => [...new Set(mark.colors.map((value) => find(value)?.name ?? "a side the legend does not name"))].join(" and ");
    const holder = ({ mark }: Town) => (mark.kind === "held" ? find(mark.colors[0] ?? "") : undefined);
    const paint = (town: Town) => {
      const held = holder(town);
      return held ? sideColor(held) : town.mark.kind === "held" ? UNKNOWN : CONTESTED;
    };
    const status = ({ mark }: Town) => `${mark.kind === "held" ? "held by" : mark.kind === "contested" ? "contested by" : "shared by"} ${names(mark)}`;
    const id = (town: Town) => `${war.id} ${town.lat} ${town.lon}`;
    const items = read.towns.map((town): MapItem => {
      const { mark, pressure } = town;
      const url = `https://en.wikipedia.org/w/index.php?oldid=${newest.revid}`;
      return {
        id: id(town),
        title: `${town.name}: ${status(town)}`,
        at: { lat: town.lat, lon: town.lon },
        weight: town.size >= 20 ? 3 : town.size >= 12 ? 2 : town.size >= 8 ? 1 : 0,
        color: paint(town),
        facts: facts(
          ["War", war.name], ["Pressure from", [...new Set(pressure.map(names))].join(", ")], ["Surrounded", pressure.some(({ kind }) => kind === "surrounded") && "Yes"],
          ["Map last edited", newest.timestamp.slice(0, 10)], ["Reliability", "Wikipedia editors, from news reports. It can be wrong or behind"],
        ),
        link: town.article ? `https://en.wikipedia.org/wiki/${encodeURIComponent(town.article.replaceAll(" ", "_")).replaceAll("%2F", "/").replaceAll("%23", "#")}` : url,
        sourceName: "Wikipedia", sourceUrl: url, retrievedAt: file.retrievedAt,
        raw: { page: war.pages, revision: newest.revid, mark: mark.kind, colors: mark.colors, latitude: town.lat, longitude: town.lon },
      };
    });
    const areas = war.front === false ? { patches: [], fronts: [] } : outlineAreas(read.towns.map((town) => {
      const held = holder(town);
      return { lat: town.lat, lon: town.lon, camp: held?.camp ?? town.mark.kind, color: paint(town) };
    }));
    return [{
      war, edited: newest.timestamp, items, ...areas,
      revisions: Object.fromEntries(war.pages.flatMap((title) => { const revision = pages.get(title); return revision ? [[title, revision.revid]] : []; })),
      towns: new Map(read.towns.map((town) => [id(town), { name: town.name, status: status(town) }])),
      counts: war.sides.map((entry) => ({ side: entry, towns: read.towns.filter((town) => holder(town) === entry).length })).filter(({ towns }) => towns > 0).sort((a, b) => b.towns - a.towns),
      contested: read.towns.filter(({ mark }) => mark.kind === "contested").length,
    }];
  });
  if (wars.length === 0) throw unreadable();
  return { wars, missing, skipped };
}

export interface TownChange {
  item: MapItem;
  name: string;
  before: string;
  after: string;
}
/** Towns whose mark says something else than before, large ones first. A town that is new on the map, or gone from it, is no change of hands. */
export function townChanges(before: WarState, after: WarState): TownChange[] {
  return after.items
    .flatMap((item) => {
      const [was, is] = [before.towns.get(item.id), after.towns.get(item.id)];
      return was && is && was.status !== is.status ? [{ item, name: is.name, before: was.status, after: is.status }] : [];
    })
    .sort((a, b) => b.item.weight - a.item.weight);
}

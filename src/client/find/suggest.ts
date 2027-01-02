import { z } from "zod";
import { detectIndicator } from "../../shared/indicator";
import { INSTRUMENTS } from "../../shared/markets";
import { COMMANDS, countryLink, findCommand, findCountry, findView } from "../lib/commands";
import { describeType } from "../lib/indicator-names";
import { resultsLink } from "../lib/results-link";
import { layerOf, type LayerId } from "../map/layers";
import { parseJson, type FeedFile } from "../map/read";
import { REGIONS } from "../map/view";
import { keywords, singular, words } from "./match";
import { findLink, readScope, SCOPES, type Place } from "./places";

export interface Suggestion {
  kind: "Page" | "Chart" | "Country" | "View" | "Map" | "Look up" | "Search" | "Recent";
  title: string;
  to: string;
}
export { findLink };
export type { Place };

const LIMIT = 8;

/** Everyday words for the map's layers. */
const TOPICS: readonly [LayerId[], string[]][] = [
  [["quakes"], ["earthquake", "quake", "seismic"]],
  [["control", "heat", "reports", "conflicts"], ["fighting", "conflict", "war", "warzone", "battle", "attack", "front", "frontline"]],
  [["displaced"], ["refugee", "displaced", "displacement"]],
  [["natural"], ["storm", "fire", "wildfire", "hurricane", "cyclone", "typhoon"]],
  [["disasters"], ["disaster", "flood"]],
  [["weather"], ["weather", "blizzard", "tornado"]],
  [["volcanoes"], ["volcano", "volcanoe", "eruption"]],
  [["internet"], ["internet", "outage", "blackout"]],
  [["aircraft"], ["aircraft", "plane", "jet"]],
  [["ships"], ["ship", "vessel"]],
  [["cameras"], ["camera", "webcam", "cam"]],
  [["waterways"], ["strait", "canal", "chokepoint"]],
  [["nuclear"], ["nuclear", "reactor"]],
  [["launches"], ["launch", "rocket"]],
  [["bases"], ["base"]],
];

const regionName = new Intl.DisplayNames(["en"], { type: "region", fallback: "none" });
export function parsePlaces(file: FeedFile): Place[] {
  const { countries } = parseJson(file.text, z.object({ countries: z.record(z.string(), z.tuple([z.number(), z.number()])) }));
  return Object.entries(countries).flatMap(([code, [lat, lon]]) => {
    const name = /^[A-Z]{2}$/.test(code) ? regionName.of(code) : undefined;
    return name ? [{ code, name, lat, lon, zoom: 4.5 }] : [];
  });
}

/** Whether one slip of the finger separates two words: a wrong, missing, extra or swapped letter. */
export function oneSlip(a: string, b: string): boolean {
  if (Math.min(a.length, b.length) < 5 || Math.abs(a.length - b.length) > 1) return false;
  let start = 0;
  while (start < a.length && a[start] === b[start]) start++;
  const [restA, restB] = [a.slice(start), b.slice(start)];
  return restA.slice(1) === restB.slice(1) || restA.slice(1) === restB || restA === restB.slice(1) || (restA[0] === restB[1] && restA[1] === restB[0] && restA.slice(2) === restB.slice(2));
}

/** 3 for the whole name, 2 when every typed word starts a word of it, 1 for a slip, 0 for no match. */
export function score(typed: readonly string[], name: string): number {
  const parts = words(name);
  if (typed.length === 0) return 0;
  if (typed.join(" ") === parts.join(" ")) return 3;
  if (typed.every((word) => parts.some((part) => part.startsWith(word)))) return 2;
  return typed.every((word) => parts.some((part) => part.startsWith(word) || oneSlip(word, part))) ? 1 : 0;
}

/** What the text could mean, best first. Selecting nothing and pressing Enter still works as before. */
export function suggest(text: string, countries: readonly Place[]): Suggestion[] {
  const typed = words(text);
  const scoped = readScope(text);
  if (scoped.scope !== "all") return scoped.text ? [{ kind: "Search", title: `${SCOPES[scoped.scope].name}: ${scoped.text.slice(0, 80)}`, to: findLink(text) }] : [];
  // ">" lists codes only.
  if (text.trim().startsWith(">")) return COMMANDS.filter(({ code, label }) => code.toLowerCase().startsWith(typed.join(" ")) || score(typed, label) > 0).slice(0, 12).map(({ code, label, path }) => ({ kind: "Page", title: `${label} (${code})`, to: path }));
  if (typed.length === 0 && text.trim() !== "?") return [];
  const ranked: { rank: number; suggestion: Suggestion }[] = [];
  const add = (rank: number, suggestion: Suggestion, skip = false) => { if (rank > 0 && !skip) ranked.push({ rank, suggestion }); };

  const detected = detectIndicator(text);
  if (detected.ok && detected.indicator.type !== "org") {
    add(5, { kind: "Look up", title: `${detected.indicator.value.slice(0, 80)} (${describeType(detected.indicator)})`, to: resultsLink(detected.indicator) });
  }
  const view = findView(text, countries);
  if (view) add(6, { kind: "View", ...view });
  const exact = findCommand(text);
  for (const { code, label, path } of COMMANDS) {
    const rank = path === exact ? 4 : code.toLowerCase().startsWith(typed.join(" ")) ? 2.5 : score(typed, label);
    add(rank, { kind: "Page", title: `${label} (${code})`, to: path });
  }
  for (const { symbol, name } of INSTRUMENTS) {
    const to = `/chart/${symbol}`;
    const rank = to === exact ? 4 : symbol.toLowerCase().startsWith(typed.join("")) ? 2.5 : score(typed, name);
    add(rank, { kind: "Chart", title: `${name} (${symbol})`, to });
  }

  // "earthquakes in Japan" is a topic and a place.
  const about = keywords(text);
  const topics = TOPICS.filter(([, names]) => about.some((word) => names.includes(singular(word))));
  const layers = topics.flatMap(([ids]) => ids);
  const layerPart = layers.length > 0 ? `&layers=${layers.join(",")}` : "";
  const topicName = layers.map((id) => layerOf(id).label).join(" and ");
  const rest = about.filter((word) => !topics.some(([, names]) => names.includes(singular(word))));
  const places = [...Object.entries(REGIONS).map(([name, view]) => ({ name, ...view })), ...countries];
  for (const { name, lat, lon, zoom } of places) {
    add(score(rest, name), { kind: "Map", title: topicName ? `${topicName}: ${name}` : name, to: `/map#lat=${lat.toFixed(3)}&lon=${lon.toFixed(3)}&zoom=${zoom.toFixed(2)}${layerPart}` });
  }
  if (layers.length === 0) {
    for (const { code, name } of countries) if (code) add(score(rest, name) + (code === text.trim() ? 3 : 0.1), { kind: "Country", title: `${name}: economy, weather and events`, to: countryLink(code) }, score(rest, name) === 0 && code !== text.trim());
  }
  if (layers.length > 0 && rest.length === 0) add(3, { kind: "Map", title: `Only ${topicName}`, to: `/map#${layerPart.slice(1)}` });

  const best = ranked.sort((a, b) => b.rank - a.rank).slice(0, LIMIT - 1).map(({ suggestion }) => suggestion);
  return typed.length > 0 ? [...best, { kind: "Search", title: `Live data for “${text.trim().slice(0, 80)}”`, to: findLink(text) }] : best;
}

/** Where Enter goes when no suggestion is chosen, or what is wrong with the text. */
export function destination(text: string, countries: readonly Place[] = []): { to: string } | { problem: string } {
  const command = findCommand(text);
  if (command) return { to: command };
  const scoped = readScope(text);
  if (scoped.scope !== "all") return scoped.text.length >= 2 ? { to: findLink(text) } : { problem: `Type what to search for after ${SCOPES[scoped.scope].prefix}.` };
  if (text.trim().startsWith(">")) return { problem: "No page has that code. Type HELP for the list." };
  const view = findView(text, countries);
  if (view) return { to: view.to };
  const country = text.trim().length > 2 ? findCountry(text.trim(), countries) : undefined;
  if (country?.code) return { to: countryLink(country.code) };
  const detected = detectIndicator(text);
  if (detected.ok) return { to: detected.indicator.type === "org" ? findLink(detected.indicator.value) : resultsLink(detected.indicator) };
  // A sentence can look like a broken indicator. A single word that does needs the explanation.
  return words(text).length >= 3 && /\s/.test(text.trim()) && text.length <= 300 && !/\p{C}/u.test(text.trim()) ? { to: findLink(text) } : { problem: detected.message };
}

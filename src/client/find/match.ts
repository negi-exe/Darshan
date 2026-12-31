import type { LayerId } from "../map/layers";
import type { MapItem } from "../map/parse";

/** One thing the live-data search can find. */
export interface Found {
  label: string;
  /** Set when it can be shown on the map. */
  layer?: LayerId;
  item: MapItem;
}

// Words that carry no meaning of their own in a question.
const FILLER = new Set(
  ("a about an and any anything are around at be been can current currently day days did do does for from give going had happened happening happens has have how i in into is it its last latest " +
    "list me month my near new news now of on or over past please recent recently right show situation some status tell that the there this to today tonight update updates was week were what whats when where which " +
    "who why will with you").split(" "),
);
const ALIASES: Readonly<Record<string, string[][]>> = {
  us: [["us"], ["usa"], ["united", "states"]], usa: [["us"], ["usa"], ["united", "states"]], america: [["america"], ["american"], ["us"], ["united", "states"]],
  uk: [["uk"], ["united", "kingdom"], ["britain"], ["british"]], britain: [["uk"], ["united", "kingdom"], ["britain"], ["british"]],
  quake: [["earthquake"]], hack: [["hack"], ["cyberattack"], ["ransomware"]], war: [["war"], ["fighting"], ["conflict"], ["military"]],
};

export const words = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
/** "earthquakes" to "earthquake". Rough, but both sides only need to meet. */
export const singular = (word: string) => (word.length > 3 && word.endsWith("s") && !word.endsWith("ss") ? word.slice(0, -1) : word);
/** The words that matter in what was typed. */
export const keywords = (text: string) => [...new Set(words(text).filter((word) => !FILLER.has(word)))];

/** Same word, or a longer form of it: "iran" finds "Iranian", but "niger" does not find "Nigeria". */
function sameWord(typed: string, word: string): boolean {
  if (word === typed || word === singular(typed)) return true;
  const stem = singular(typed);
  return stem.length >= 4 && word.startsWith(stem) && /^(?:s|es|n|an|ian|ians|i|ese|ish|ed|ing|ic|al)$/.test(word.slice(stem.length));
}

export interface Matches {
  items: Found[];
  /** True when nothing has every word, so these have only some of them. */
  partial: boolean;
}

/** Newest first. With no match for every word, gives those that match the most. */
export function findMatches(all: readonly Found[], text: string): Matches {
  const terms = keywords(text).map((word) => ALIASES[word] ?? ALIASES[singular(word)] ?? [[word]]);
  if (terms.length === 0) return { items: [], partial: false };
  const scored = all.map((found) => {
    const has = [...new Set(words([found.label, found.item.title, found.item.sourceName, ...found.item.facts.map(([, value]) => value)].join(" ")))];
    return { found, hits: terms.filter((term) => term.some((option) => option.every((word) => has.some((other) => sameWord(word, other))))).length };
  });
  const best = Math.max(0, ...scored.map(({ hits }) => hits));
  if (best === 0) return { items: [], partial: false };
  return {
    partial: best < terms.length,
    items: scored.filter(({ hits }) => hits === best).map(({ found }) => found).sort((a, b) => (b.item.time ?? 0) - (a.item.time ?? 0)),
  };
}

/** Takes from each kind in turn, so one busy source cannot crowd out the rest. */
export function mix(items: readonly Found[], count: number): Found[] {
  const kinds = new Map<string, Found[]>();
  for (const found of items) kinds.set(found.label, [...(kinds.get(found.label) ?? []), found]);
  const queues = [...kinds.values()];
  const chosen: Found[] = [];
  for (let turn = 0; chosen.length < count && queues.some((queue) => turn < queue.length); turn++) {
    for (const queue of queues) if (queue[turn]) chosen.push(queue[turn] as Found);
  }
  return chosen.slice(0, count);
}

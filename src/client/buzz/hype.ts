import { z } from "zod";
import { wikipediaCategories } from "../lib/api";
import { parseJson } from "../map/read";
import type { Row } from "../monitor/data";

export const PLACES = ["Google", "Wikipedia", "Bluesky", "Mastodon", "Hacker News", "Imgflip", "CoinGecko"] as const;
export type PlaceName = (typeof PLACES)[number];
export interface Seen {
  place: PlaceName;
  row: Row;
}
export interface Hype {
  topic: string;
  seen: Seen[];
  /** How many of the places have it. */
  places: number;
}

const words = (text: string) => text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/['’]s\b/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const splitTag = (tag: string) => tag.replace(/^#/, "").replace(/(\p{Ll})(\p{Lu})/gu, "$1 $2").replace(/(\p{L})(\p{N})/gu, "$1 $2");
const nameOf = ({ place, row }: Seen) => (place === "Mastodon" && row.title.startsWith("#") ? splitTag(row.title) : place === "Wikipedia" ? row.title.replace(/ \([^)]*\)$/, "") : row.title);
/** Everything a source says about a topic, where another topic's name may appear. */
const textOf = (seen: Seen) => [nameOf(seen), ...seen.row.facts.filter(([label]) => label === "In the news" || label === "What it is about" || label === "Summary").map(([, value]) => value)];

/** Capitalized without being a name of anything. */
const ORDINARY = new Set("january february march april may june july august september october november december monday tuesday wednesday thursday friday saturday sunday english new the this that these those what when where which while who why how with from after before for and but they their there here his her him she you your our its all are has have was were will can could would should not now one two three first last more most many some several users people posts fans video year years day today world show live news online says said ask tell just also other others both each only over under into about against former president american americas national international british chinese russian european videos gulf".split(" "));
/** Places whose text is written as sentences, where a capital letter inside one marks a name. */
const SENTENCES: readonly PlaceName[] = ["Bluesky", "Mastodon"];
/** The names inside a sentence, such as "Harry Potter" in "Adult Harry Potter fandom". */
function namesIn(text: string): string[] {
  const runs = text.matchAll(/(?<before>^|[.!?:]\s+|\S\s+)(?<run>\p{Lu}[\p{L}\p{N}.&-]*(?:['’]\p{L}+)?(?::?\s+(?:(?:of|the|vs\.?)\s+)?\p{Lu}[\p{L}\p{N}&-]*)*)/gu);
  return [...runs].flatMap(({ groups }) => {
    const run = (groups?.["run"] ?? "").replace(/['’]s$/, "").replace(/[.:]+$/, "");
    const parts = run.split(/\s+/);
    // The first word of a sentence has a capital anyway.
    const starts = !/^[^.!?:]\s|[^.!?:\s]\s+$/.test(groups?.["before"] ?? "");
    // Parts of a longer name are left out: "John" and "National" would match by chance.
    return parts.length > 1 ? [run, ...(starts && parts.length > 2 ? [parts.slice(1).join(" ")] : [])] : starts ? [] : [run];
  }).filter((name) => words(name).length >= 4 && !words(name).split(" ").every((word) => ORDINARY.has(word) || word.length < 3));
}

/**
 * Topics that show up in more than one place at the same time. Names of things are looked for in the
 * other places' lists and headlines, word for word. It misses topics that go by different names.
 */
export function findHype(all: readonly Seen[]): Hype[] {
  const texts = all.map((seen) => {
    const original = textOf(seen);
    const own = words(nameOf(seen));
    return { seen, own, original, joined: own.replaceAll(" ", ""), text: ` ${original.map(words).join(" | ")} `, exact: ` ${original.join(" | ").replace(/['’]s\b/g, "").replace(/[^\p{L}\p{N}]+/gu, " ")} ` };
  });
  const candidates = texts.flatMap(({ seen, original }) => {
    const topic = nameOf(seen);
    const inside = SENTENCES.includes(seen.place) && !seen.row.title.startsWith("#") ? original.flatMap(namesIn).map((name) => ({ topic: name, name: true })) : [];
    // Whole sentences are not names of topics.
    return [...(words(topic).split(" ").length <= 6 ? [{ topic, name: seen.place === "Wikipedia" && topic === seen.row.title }] : []), ...inside];
  });
  const found = new Map<string, Hype>();
  for (const { topic, name } of candidates) {
    const own = words(topic);
    const joined = own.replaceAll(" ", "");
    if (joined.length < 4 || /^\d+$/.test(joined) || found.has(joined)) continue;
    // One ordinary word, such as "start", is everywhere. Only a name counts, with its capital letter.
    // "King (2026 film)" does not: Wikipedia adds the brackets because the name means many things.
    const single = !own.includes(" ");
    if (single && ORDINARY.has(own)) continue;
    const matches = texts.filter((other) => other.joined === joined || (single ? name && other.exact.includes(` ${topic} `) : other.text.includes(` ${own} `)));
    const places = new Set(matches.map((match) => match.seen.place)).size;
    if (places > 1) found.set(joined, { topic, places, seen: matches.map((match) => match.seen).sort((a, b) => PLACES.indexOf(a.place) - PLACES.indexOf(b.place)) });
  }
  const ranked = [...found.values()].sort((a, b) => b.places - a.places || b.seen.length - a.seen.length || b.topic.length - a.topic.length || a.topic.localeCompare(b.topic));
  // "Harry" adds nothing next to "Harry Potter" when the same entries carry both.
  return ranked.filter((item) => !ranked.some((other) => other !== item && ` ${words(other.topic)} `.includes(` ${words(item.topic)} `) && item.seen.every((seen) => other.seen.includes(seen)))).slice(0, 25);
}

const answerSchema = z.object({
  continue: z.record(z.string(), z.string()).optional(),
  query: z.object({
    normalized: z.array(z.object({ from: z.string(), to: z.string() })).default([]),
    redirects: z.array(z.object({ from: z.string(), to: z.string() })).default([]),
    pages: z.array(z.object({ title: z.string(), missing: z.boolean().optional(), invalid: z.boolean().optional(), categories: z.array(z.object({ title: z.string() })).default([]) })),
  }),
});
/** "People's" is left alone, for places such as the People's Republic of China. */
const ABOUT_PEOPLE = /\bpeople\b(?!['’]s)|\bpersons?\b|\bbirths\b|\bdeaths\b|\bsurnames?\b|\bgiven names?\b|\bmen\b|\bwomen\b|disambiguation|\bvictims?\b|\bdescent\b|\b(?:actors|actresses|singers|players|politicians|criminals)\b/i;
const EVENT_OF_ONE = /^(?:Killing|Murder|Death|Assassination|Disappearance|Suicide|Shooting|Trial|Arrest|Personal life|Family) of\b/;

/**
 * The topics that Wikipedia has an article on that is not about a person. Only these get the archive and
 * alert buttons. Anything it cannot tell stays a plain topic, so a missed name is never followed.
 */
export async function findThings(topics: readonly string[], signal: AbortSignal): Promise<string[]> {
  const asked = topics.filter((topic) => !/[|[\]{}<>#]/.test(topic)).slice(0, 50);
  if (asked.length === 0) return [];
  const categories = new Map<string, string[]>();
  const names = new Map<string, string>();
  let from: Record<string, string> | undefined = {};
  for (let round = 0; from && round < 4; round++) {
    const answer: z.infer<typeof answerSchema> = parseJson(await (await wikipediaCategories(asked, from, signal)).text(), answerSchema);
    for (const { from: old, to } of [...answer.query.normalized, ...answer.query.redirects]) names.set(old, to);
    for (const page of answer.query.pages) if (!page.missing && !page.invalid) categories.set(page.title, [...(categories.get(page.title) ?? []), ...page.categories.map(({ title }) => title)]);
    from = answer.continue;
  }
  // With categories still missing, "not about a person" cannot be said of any of them.
  if (from) return [];
  const article = (title: string) => {
    let name = title;
    for (let step = 0; step < 3; step++) name = names.get(name) ?? name;
    return name;
  };
  return asked.filter((topic) => {
    const title = article(topic);
    const list = categories.get(title);
    return list !== undefined && list.length > 0 && !EVENT_OF_ONE.test(title) && !list.some((category) => ABOUT_PEOPLE.test(category));
  });
}

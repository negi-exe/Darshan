// Rebuilds public/map/sites.json, the map's fixed places, from Wikidata (CC0).
import { writeFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";

const answer = z.object({
  results: z.object({
    bindings: z.array(z.object({ i: z.object({ value: z.string() }), l: z.object({ value: z.string() }), c: z.object({ value: z.string() }) })),
  }),
});

/** @param {string} where @param {string} name what to call each place: by default its English label */
async function query(where, name = '?i rdfs:label ?l. FILTER(LANG(?l) = "en")') {
  const sparql = `SELECT DISTINCT ?i ?l ?c WHERE { ${where} ?i wdt:P625 ?c. ${name} FILTER NOT EXISTS { ?i wdt:P576|wdt:P3999|wdt:P582 ?end } }`;
  const response = await fetch("https://query.wikidata.org/sparql", {
    method: "POST",
    headers: { Accept: "application/sparql-results+json", "Content-Type": "application/x-www-form-urlencoded", "User-Agent": "osint-workbench/1.0" },
    body: new URLSearchParams({ query: sparql }),
  });
  if (!response.ok) throw new Error(`Wikidata answered with status ${response.status}`);
  /** @type {Map<string, [string, string, number, number]>} */
  const places = new Map();
  for (const { i, l, c } of answer.parse(await response.json()).results.bindings) {
    const id = /\/(Q\d+)$/.exec(i.value)?.[1];
    const point = /^Point\((-?[\d.]+) (-?[\d.]+)\)$/.exec(c.value);
    if (id && point) places.set(id, [id, l.value, Number(Number(point[2]).toFixed(4)), Number(Number(point[1]).toFixed(4))]);
  }
  return [...places.values()].sort((a, b) => Number(a[0].slice(1)) - Number(b[0].slice(1)));
}

/** @param {...string} ids */
const types = (...ids) => `VALUES ?t { ${ids.map((id) => `wd:${id}`).join(" ")} } ?i wdt:P31 ?t.`;
// Named by id, because many other places share these names.
const waterways = ["Q79883", "Q83318", "Q48359", "Q899", "Q7350", "Q36124", "Q127031", "Q159898", "Q104662", "Q6514", "Q35958", "Q144825", "Q908741", "Q192790", "Q745025", "Q204715"];

// Where the internet outage layer draws a country, by its two-letter code.
const countries = Object.fromEntries((await query("", "?i wdt:P297 ?l.")).map(([, code, lat, lon]) => [code, [lat, lon]]));

const sites = {
  source: "https://www.wikidata.org/",
  retrievedAt: new Date().toISOString(),
  nuclear: await query(types("Q134447")),
  // Wikidata also marks many civil airports with a military past as air bases.
  bases: (await query(types("Q245016", "Q695850"))).filter(([, name]) => !/\b(airport|aerodrome|airfield|airstrip)\b/i.test(name)),
  spaceports: await query(types("Q194188")),
  countries,
  waterways: await query(`VALUES ?i { ${waterways.map((id) => `wd:${id}`).join(" ")} }`),
};
const counts = { nuclear: sites.nuclear.length, bases: sites.bases.length, spaceports: sites.spaceports.length, waterways: sites.waterways.length, countries: Object.keys(countries).length };
if (counts.nuclear < 150 || counts.bases < 1_000 || counts.spaceports < 20 || counts.waterways < 12 || counts.countries < 230) throw new Error(`Too few places, nothing was changed: ${JSON.stringify(counts)}`);
writeFileSync(path.join(import.meta.dirname, "../public/map/sites.json"), `${JSON.stringify(sites)}\n`);
console.log(JSON.stringify(counts));

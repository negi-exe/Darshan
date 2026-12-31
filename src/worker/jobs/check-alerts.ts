import { z } from "zod";
import { plainWords, type AlertRule } from "../../shared/alerts";
import type { Headline } from "../../shared/headlines";
import { INSTRUMENTS } from "../../shared/markets";
import { tickerUrl, USGS } from "../map/feeds";
import { createClient } from "../sources/http";
import { limitStore, recordOutcome } from "../sources/store";
import { SourceError, unavailable } from "../sources/types";

type Rule = Pick<AlertRule, "id" | "kind" | "subject" | "label" | "measure" | "threshold"> & { met: number };
interface Hit { key: string; title: string; link?: string; raw: unknown }
interface Finding {
  rule: Rule;
  value?: string;
  met?: boolean;
  hits: Hit[];
  problem?: string;
}
interface Checked { findings: Finding[]; sourceName: string; sourceUrl: string }

const RULE_COLUMNS = "id, kind, subject, label, measure, threshold, met";
const decimal = z.string().regex(/^\d+(\.\d+)?$/).transform(Number);
const ticker = z.object({ error: z.array(z.string()), result: z.record(z.string(), z.unknown()).optional() });
const quote = z.object({ c: z.tuple([decimal]).rest(z.unknown()) });
const numbers = z.array(z.number().nullable());
const forecast = z.object({ daily: z.object({ time: z.array(z.string()), temperature_2m_max: numbers, temperature_2m_min: numbers, precipitation_sum: numbers, wind_speed_10m_max: numbers }) });
const quakes = z.object({ features: z.array(z.object({ id: z.string(), properties: z.object({ mag: z.number().nullable(), place: z.string().nullable(), time: z.number(), url: z.string() }) })) });

const WEATHER = {
  hottest: { field: "temperature_2m_max", unit: "°C", past: (value: number, line: number) => value > line, text: "a high of" },
  coldest: { field: "temperature_2m_min", unit: "°C", past: (value: number, line: number) => value < line, text: "a low of" },
  rain: { field: "precipitation_sum", unit: "mm", past: (value: number, line: number) => value > line, text: "rain or melted snow of" },
  wind: { field: "wind_speed_10m_max", unit: "km/h", past: (value: number, line: number) => value > line, text: "wind up to" },
} as const;

/** Kraken's pairs of one kind. It wants shares and funds in a request of their own. */
async function checkPrices(db: D1Database, rules: Rule[], token: boolean, now: Date): Promise<Checked> {
  const pairOf = (rule: Rule) => INSTRUMENTS.find(({ symbol }) => symbol === rule.subject)?.pair ?? "";
  const url = tickerUrl([...new Set(rules.map(pairOf))].sort().join(","), token);
  const answer = await ask(db, url, ticker);
  if (!answer.result || answer.error.length > 0) throw unavailable("Kraken could not answer.");
  const { result } = answer;
  return {
    sourceName: "Kraken", sourceUrl: url,
    findings: rules.map((rule): Finding => {
      const raw = result[pairOf(rule)];
      const parsed = quote.safeParse(raw);
      // Kraken gives 0 for a token nobody has traded yet. That is not a price.
      if (!parsed.success || parsed.data.c[0] <= 0) return { rule, hits: [], problem: "Kraken gave no price for this." };
      const last = parsed.data.c[0];
      const met = rule.measure === "above" ? last > rule.threshold : last < rule.threshold;
      const hits = met && !rule.met ? [{ key: now.toISOString(), title: `${rule.label} is ${last}, ${rule.measure} ${rule.threshold}`, link: `/chart/${rule.subject}`, raw }] : [];
      return { rule, value: String(last), met, hits };
    }),
  };
}

/** One request covers every place. */
async function checkWeather(db: D1Database, rules: Rule[]): Promise<Checked> {
  const places = [...new Set(rules.map(({ subject }) => subject))].sort();
  const [lats, lons] = [0, 1].map((part) => places.map((place) => place.split(",")[part]).join(","));
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${lats}&longitude=${lons}&daily=${Object.values(WEATHER).map(({ field }) => field).join(",")}&forecast_days=2&timezone=auto`;
  // One place comes as an object, several as a list.
  const answer = await ask(db, url, z.union([z.array(forecast), forecast.transform((one) => [one])]));
  return {
    sourceName: "Open-Meteo", sourceUrl: url,
    findings: rules.map((rule): Finding => {
      const daily = answer[places.indexOf(rule.subject)]?.daily;
      const measure = WEATHER[rule.measure as keyof typeof WEATHER];
      const days = daily?.time.flatMap((day, index) => { const value = daily[measure.field][index]; return value == null ? [] : [{ day, value }]; }) ?? [];
      if (days.length === 0) return { rule, hits: [], problem: "Open-Meteo gave no forecast for this place." };
      return {
        rule,
        value: days.map(({ day, value }) => `${value} ${measure.unit} on ${day}`).join(", "),
        hits: days.filter(({ value }) => measure.past(value, rule.threshold)).map(({ day, value }) => ({
          key: day, title: `${rule.label}: ${measure.text} ${value} ${measure.unit} forecast for ${day}`, link: weatherLink(rule), raw: { day, [measure.field]: value },
        })),
      };
    }),
  };
}
function weatherLink({ subject, label }: Rule): string {
  const [lat = "", lon = ""] = subject.split(",");
  return `/weather#${new URLSearchParams({ lat, lon, name: label }).toString()}`;
}

async function checkQuakes(db: D1Database, rules: Rule[], now: Date): Promise<Checked> {
  const url = `${USGS}/4.5_day.geojson`;
  const { features } = await ask(db, url, quakes);
  const strongest = Math.max(0, ...features.map(({ properties }) => properties.mag ?? 0));
  return {
    sourceName: "US Geological Survey", sourceUrl: url,
    findings: rules.map((rule) => ({
      rule,
      value: features.length > 0 ? `the strongest of the last day was ${strongest}` : "none of magnitude 4.5 or more in the last day",
      hits: features.filter(({ properties }) => (properties.mag ?? 0) >= rule.threshold && properties.time > now.getTime() - 86_400_000).slice(0, 20).map(({ id, properties }) => ({
        key: id, title: `Magnitude ${properties.mag} earthquake, ${properties.place ?? "place not given"}`,
        ...(properties.url.startsWith("https://earthquake.usgs.gov/") ? { link: properties.url } : {}), raw: { id, ...properties },
      })),
    })),
  };
}

async function ask<T>(db: D1Database, url: string, schema: z.ZodType<T>): Promise<T> {
  const answer = await createClient(new Set([new URL(url).hostname]), limitStore(db)).getJson({ url, accept: "application/json", schema });
  if (!answer.found) throw unavailable("The source has no such page any more.");
  return answer.body;
}

function save(db: D1Database, { findings, sourceName, sourceUrl }: Checked, now: Date): D1PreparedStatement[] {
  const at = now.toISOString();
  return findings.flatMap(({ rule, value, met, hits, problem }) => [
    problem === undefined
      ? db.prepare("UPDATE alert_rules SET checked_at = ?, checked_value = ?, met = ?, problem = NULL WHERE id = ?").bind(at, value ?? null, met ? 1 : 0, rule.id)
      : db.prepare("UPDATE alert_rules SET problem = ? WHERE id = ?").bind(problem, rule.id),
    // The alert may have been deleted since it was read, so the row is taken from the table.
    ...hits.map((hit) => db
      .prepare(`INSERT OR IGNORE INTO alert_hits (id, rule_id, event_key, title, link, source_name, source_url, retrieved_at, raw_json)
                SELECT ?, id, ?, ?, ?, ?, ?, ?, ? FROM alert_rules WHERE id = ?`)
      .bind(crypto.randomUUID(), hit.key, hit.title, hit.link ?? null, sourceName, sourceUrl, at, JSON.stringify(hit.raw), rule.id)),
  ]);
}

/** Checks every alert, or one that was just made. A source that fails leaves the last good answer and says why. */
export async function checkAlerts(db: D1Database, now: Date, only?: string): Promise<{ rules: number; failed: number }> {
  const { results: rules } = await (only === undefined
    ? db.prepare(`SELECT ${RULE_COLUMNS} FROM alert_rules WHERE kind IN ('price', 'weather', 'quake')`)
    : db.prepare(`SELECT ${RULE_COLUMNS} FROM alert_rules WHERE id = ?`).bind(only)
  ).all<Rule>();
  const token = (rule: Rule) => INSTRUMENTS.find(({ symbol }) => symbol === rule.subject)?.token ?? false;
  const jobs: { name: string; rules: Rule[]; check: (rules: Rule[]) => Promise<Checked> }[] = [
    { name: "alerts-prices", rules: rules.filter((rule) => rule.kind === "price" && !token(rule)), check: (some) => checkPrices(db, some, false, now) },
    { name: "alerts-shares", rules: rules.filter((rule) => rule.kind === "price" && token(rule)), check: (some) => checkPrices(db, some, true, now) },
    // Forecasts change slowly, so the timer asks once an hour.
    { name: "alerts-weather", rules: only !== undefined || now.getUTCMinutes() < 15 ? rules.filter(({ kind }) => kind === "weather") : [], check: (some) => checkWeather(db, some) },
    { name: "alerts-quakes", rules: rules.filter(({ kind }) => kind === "quake"), check: (some) => checkQuakes(db, some, now) },
  ];
  let failed = 0;
  await Promise.all(jobs.filter((job) => job.rules.length > 0).map(async (job) => {
    const started = Date.now();
    try {
      const checked = await job.check(job.rules);
      await db.batch([...save(db, checked, now), ...recordOutcome(db, job.name, { status: "ok", findings: [], retrievedAt: now.toISOString(), sourceUrl: "", warnings: [], notes: [] }, Date.now() - started, now)]);
    } catch (error) {
      if (!(error instanceof SourceError)) throw error;
      failed++;
      const { failure } = error;
      const findings = job.rules.map((rule): Finding => ({ rule, hits: [], problem: failure.message }));
      await db.batch([...save(db, { findings, sourceName: "", sourceUrl: "" }, now), ...recordOutcome(db, job.name, failure, Date.now() - started, now)]);
    }
  }));
  return { rules: rules.length, failed };
}

/** Compares newly saved headlines with the owner's words. Returns how many alerts it made. */
export async function checkHeadlines(db: D1Database, ownerId: number, items: readonly Headline[], source: { url: string; retrievedAt: string }): Promise<number> {
  const { results: rules } = await db.prepare(`SELECT ${RULE_COLUMNS} FROM alert_rules WHERE owner_id = ? AND kind = 'headline'`).bind(ownerId).all<Rule>();
  if (rules.length === 0) return 0;
  const titles = items.map((item) => ({ item, words: ` ${plainWords(item.title)}` }));
  const findings = rules.map((rule): Finding => {
    // From the start of a word, so "strait" also finds "straits".
    const found = titles.filter(({ words }) => words.includes(` ${rule.subject}`));
    return { rule, value: `${found.length} in the newest ${items.length} saved`, hits: found.slice(0, 10).map(({ item }) => ({ key: item.url, title: item.title, link: item.url, raw: item })) };
  });
  const results = await db.batch(save(db, { findings, sourceName: "GDELT", sourceUrl: source.url }, new Date(source.retrievedAt)));
  return results.reduce((sum, { meta }) => sum + meta.changes, 0) - rules.length;
}

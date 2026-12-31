import { z } from "zod";
import { findInstrument } from "./markets";

export const MEASURES = {
  price: { above: "Rises above", below: "Falls below" },
  weather: { hottest: "A day hotter than (°C)", coldest: "A night colder than (°C)", rain: "A day with more rain than (mm)", wind: "Wind stronger than (km/h)" },
} as const;
/** The file of USGS that is checked holds nothing smaller. */
export const SMALLEST_QUAKE = 4.5;
export const MOST_ALERTS = 25;
/** Minutes between checks by the server. The same number is in wrangler.jsonc. */
export const CHECK_MINUTES = 15;
export const KEEP_DAYS = 90;

export const position = /^-?\d{1,2}(?:\.\d{1,3})?,-?\d{1,3}(?:\.\d{1,3})?$/;
const label = z.string().trim().min(1).max(120);

/** Lower case words with single spaces, so that punctuation does not matter. */
export const plainWords = (text: string) => (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).join(" ");

export const newAlertSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("price"), subject: z.string().refine((symbol) => findInstrument(symbol)?.symbol === symbol), measure: z.enum(["above", "below"]), threshold: z.number().positive().max(1e9) }),
  z.object({ kind: z.literal("weather"), subject: z.string().regex(position).refine((text) => { const [lat = 91, lon = 181] = text.split(",").map(Number); return Math.abs(lat) <= 90 && Math.abs(lon) <= 180; }), label, measure: z.enum(["hottest", "coldest", "rain", "wind"]), threshold: z.number().min(-90).max(1_000) }),
  z.object({ kind: z.literal("quake"), threshold: z.number().min(SMALLEST_QUAKE).max(10) }),
  z.object({ kind: z.literal("headline"), subject: z.string().trim().max(80).transform(plainWords).pipe(z.string().min(3)) }),
]);
export type NewAlert = z.infer<typeof newAlertSchema>;

const rule = z.object({
  id: z.string(),
  kind: z.enum(["price", "weather", "quake", "headline"]),
  subject: z.string(),
  label: z.string(),
  measure: z.string(),
  threshold: z.number(),
  /** The last check that worked, and what it found. */
  checkedAt: z.string().nullable(),
  checkedValue: z.string().nullable(),
  /** Why the newest check failed. Null when it worked. */
  problem: z.string().nullable(),
});
export type AlertRule = z.infer<typeof rule>;

const hit = z.object({
  id: z.string(),
  title: z.string(),
  link: z.string().nullable(),
  sourceName: z.string(),
  sourceUrl: z.string(),
  retrievedAt: z.string(),
  raw: z.unknown(),
  seen: z.boolean(),
});
export type AlertHit = z.infer<typeof hit>;

/** Hits are the newest 100. unseen counts all of them. */
export const alertsSchema = z.object({ rules: z.array(rule), hits: z.array(hit), unseen: z.int() });
export type Alerts = z.infer<typeof alertsSchema>;

/** What an alert waits for, in words. */
export function describeRule({ kind, label, measure, threshold }: Pick<AlertRule, "kind" | "label" | "measure" | "threshold">): string {
  if (kind === "price") return `${label} ${measure === "above" ? "rises above" : "falls below"} ${threshold}`;
  if (kind === "quake") return `An earthquake of magnitude ${threshold} or more, anywhere`;
  if (kind === "headline") return `A headline with “${label}”`;
  const words: Record<string, string> = { hottest: `hotter than ${threshold} °C`, coldest: `colder than ${threshold} °C`, rain: `more than ${threshold} mm of rain in a day`, wind: `wind above ${threshold} km/h` };
  return `${label}: ${words[measure] ?? measure}, today or tomorrow`;
}

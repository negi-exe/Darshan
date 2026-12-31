import { z } from "zod";

/** Every feed the map can ask for. The Worker decides the address behind each one. */
export const FEED_IDS = [
  "quakes-week", "quakes-month", "natural", "disasters", "conflicts", "reports", "headlines",
  "aircraft", "ships", "ship-details", "cameras-fi", "cameras-london", "cameras-sg",
  "weather-us", "volcanoes", "internet", "launches",
  "quotes", "stock-quotes", "candles", "fx-rates", "yields", "yields-previous",
  "exploited", "outbreaks", "space-scales", "space-kp",
] as const;
export type FeedId = (typeof FEED_IDS)[number];

/** Sent with every feed, so the browser can show where and when the data came from. */
export const SOURCE_URL_HEADER = "X-Source-Url";
export const RETRIEVED_AT_HEADER = "X-Retrieved-At";

const QUARTER_MS = 15 * 60_000;
/** How far back the reports layer goes. Each quarter-hour is one request. */
export const REPORT_SLICES = 16;

/** GDELT's file names: the UTC time of a quarter-hour, as YYYYMMDDHHMMSS. */
export function sliceName(time: number): string {
  return new Date(Math.floor(time / QUARTER_MS) * QUARTER_MS).toISOString().replace(/\D/g, "").slice(0, 14);
}

export function recentSlices(now: number, count = REPORT_SLICES): string[] {
  return Array.from({ length: count }, (_, index) => sliceName(now - index * QUARTER_MS));
}

export const briefingRequestSchema = z.object({
  items: z.array(z.object({ id: z.int().min(1).max(999), text: z.string().trim().min(1).max(300) })).min(1).max(60),
});
export type BriefingRequest = z.infer<typeof briefingRequestSchema>;

export const briefingSchema = z.object({
  /** Each point names the items it rests on. Points without a valid one are dropped by the Worker. */
  points: z.array(z.object({ text: z.string(), sources: z.array(z.int()) })),
  dropped: z.int(),
  model: z.string(),
  writtenAt: z.string(),
  remainingToday: z.int(),
});
export type Briefing = z.infer<typeof briefingSchema>;

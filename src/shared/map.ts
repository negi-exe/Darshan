import { z } from "zod";

/** Every feed the map can ask for. The Worker decides the address behind each one. */
export const FEED_IDS = [
  "quakes-week", "quakes-month", "natural", "disasters", "conflicts", "reports", "headlines",
  "aircraft", "ships", "ship-details", "cameras-fi", "cameras-london", "cameras-sg",
  "weather-us", "volcanoes", "internet", "launches",
  "quotes", "stock-quotes", "candles", "fx-rates", "yields", "yields-previous",
  "heat", "displaced", "displaced-countries",
  "exploited", "outbreaks", "space-scales", "space-kp",
  "candles-daily", "economies", "economy", "countries", "commodities", "calendar-fed", "calendar-us", "calendar-eu", "city-weather", "radar",
  "searches", "wiki-top", "bluesky-topics", "mastodon-tags", "mastodon-links", "hacker-news", "meme-templates", "coin-searches", "youtube-short",
] as const;
export type FeedId = (typeof FEED_IDS)[number];

/** Sent with every feed, so the browser can show where and when the data came from. */
export const SOURCE_URL_HEADER = "X-Source-Url";
export const RETRIEVED_AT_HEADER = "X-Retrieved-At";

/** Questions with typed text or a place in them. They are sent in a request body, never in an address. */
export const SEARCH_IDS = ["places", "cves", "rules", "forecast", "air"] as const;
export type SearchId = (typeof SEARCH_IDS)[number];
export const searchRequestSchema = z.object({ text: z.string().trim().min(2).max(200) });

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

/** The names shown to the analyst. */
export const AI_SERVICES = { mistral: "Mistral", cloudflare: "Cloudflare Workers AI" } as const;
/** The optional services that the owner has set up. AI first choice first. */
export const aiInfoSchema = z.object({ services: z.array(z.string()), youtube: z.boolean() });
export type AiInfo = z.infer<typeof aiInfoSchema>;

/**
 * briefing: points on what happened, or the answer to a question. overview: what stands out on a page or
 * in a table, and what it means. topics: one line for each entry of a list of trends.
 */
export const briefingRequestSchema = z.object({
  kind: z.enum(["briefing", "overview", "topics"]).default("briefing"),
  question: z.string().trim().min(1).max(300).optional(),
  /** What the list is, in Darshan's own words. */
  about: z.string().trim().min(1).max(6_000).optional(),
  items: z.array(z.object({ id: z.int().min(1).max(999), text: z.string().trim().min(1).max(800) })).min(1).max(60)
    // What the free allowances are worked out for.
    .refine((items) => items.reduce((sum, { text }) => sum + text.length, 0) <= 18_000),
});
export type BriefingRequest = z.input<typeof briefingRequestSchema>;

export const briefingSchema = z.object({
  /** Each point names the items it rests on. Points without a valid one are dropped by the Worker. */
  points: z.array(z.object({ text: z.string(), sources: z.array(z.int()) })),
  dropped: z.int(),
  service: z.string(),
  model: z.string(),
  /** Why the first choice did not answer, when another service did. */
  note: z.string().nullable(),
  writtenAt: z.string(),
  remainingToday: z.int(),
});
export type Briefing = z.infer<typeof briefingSchema>;

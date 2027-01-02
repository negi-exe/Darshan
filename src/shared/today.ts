import { z } from "zod";
import { findInstrument } from "./markets";

const time = z.iso.datetime();
/** What was on the screen when the analyst last caught up. A part that had not loaded keeps its older time. */
export const seenSchema = z.object({
  prices: z.object({ at: time, values: z.record(z.string().refine((symbol) => findInstrument(symbol)?.symbol === symbol), z.number().positive()) }).optional(),
  /** The version of each of Wikipedia's map pages. */
  wars: z.object({ at: time, values: z.record(z.string().min(1).max(120), z.int().positive()) }).optional(),
});
export type Seen = z.infer<typeof seenSchema>;

export const caughtUpSchema = z.object({
  seen: seenSchema,
  /** The newest alert and watchlist change that were shown. Later ones stay new. */
  alertsUpTo: time.nullable(),
  changesUpTo: time.nullable(),
});
export type CaughtUp = z.infer<typeof caughtUpSchema>;

/** Null until the first time. */
export const lookSchema = z.object({ look: z.object({ at: z.string(), seen: seenSchema }).nullable() });
export type Look = z.infer<typeof lookSchema>["look"];

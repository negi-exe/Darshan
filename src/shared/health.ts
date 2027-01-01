import { z } from "zod";

const healthSchema = z.object({
  id: z.string(),
  /** Null when it has not been asked since counting began. */
  lastStatus: z.enum(["ok", "empty", "rate_limited", "unavailable"]).nullable(),
  lastMessage: z.string().nullable(),
  lastSuccessAt: z.string().nullable(),
  lastFailureAt: z.string().nullable(),
  /** The last seven days, today included. */
  week: z.object({ requests: z.int(), rateLimited: z.int(), failures: z.int(), averageMs: z.int() }),
});
export const sourceHealthSchema = z.object({
  checkedAt: z.string(),
  sources: z.array(
    healthSchema.extend({
      name: z.string(),
      configured: z.boolean(),
      /** The name of its secret, never the value. */
      key: z.object({ name: z.string(), required: z.boolean(), added: z.boolean(), url: z.string() }).nullable(),
      limit: z.string(),
      quota: z.object({ used: z.int(), most: z.int(), days: z.int() }).nullable(),
      /** Set while Darshan is waiting before it asks again. */
      waitUntil: z.string().nullable(),
    }),
  ),
  /** The map, monitor, weather and alert feeds. */
  feeds: z.array(healthSchema),
});
export type SourceHealth = z.infer<typeof sourceHealthSchema>;
export type HealthRow = z.infer<typeof healthSchema>;

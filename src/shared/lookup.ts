import { z } from "zod";
import { INDICATOR_TYPES, indicatorSchema } from "./indicator";

export const lookupRequestSchema = z.object({ indicator: indicatorSchema });

export const findingSchema = z.object({
  title: z.string(),
  value: z.string(),
  // Provenance. Each finding carries its own so it can be saved to a case unchanged.
  sourceName: z.string(),
  sourceUrl: z.string(),
  retrievedAt: z.string(),
  /** What the source said, after personal fields were removed. */
  raw: z.unknown(),
});
export type Finding = z.infer<typeof findingSchema>;

const failureSchema = z.object({
  status: z.enum(["rate_limited", "unavailable", "not_configured"]),
  message: z.string(),
  retryAt: z.string().optional(),
  /** The address that was asked, so the analyst can try it from their own computer. */
  sourceUrl: z.string().optional(),
});
export type SourceFailure = z.infer<typeof failureSchema>;

const answerSchema = z.object({
  /** empty: the source answered and has nothing. It never means the source failed. */
  status: z.enum(["ok", "empty"]),
  findings: z.array(findingSchema),
  retrievedAt: z.string(),
  sourceUrl: z.string(),
  /** Parts that could not be fetched. When there are any, the answer is incomplete. */
  warnings: z.array(z.string()),
  /** Plain facts about the answer, such as which name was looked up. */
  notes: z.array(z.string()),
});
export type SourceAnswer = z.infer<typeof answerSchema>;

export const lookupResponseSchema = z.discriminatedUnion("status", [
  answerSchema.extend({
    cached: z.boolean(),
    /** Set when the source just failed and this is an older answer past its use-by date. */
    stale: failureSchema.nullable(),
  }),
  failureSchema,
]);
export type LookupResponse = z.infer<typeof lookupResponseSchema>;

export const sourceListSchema = z.object({
  sources: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      description: z.string(),
      accepts: z.array(z.enum(INDICATOR_TYPES)),
      configured: z.boolean(),
      manualOnly: z.boolean(),
      /** The source this one stands in for. */
      fallbackFor: z.string().optional(),
      termsUrl: z.string(),
      /** False when the source's addresses only answer programs, not browsers. */
      linksOpen: z.boolean(),
    }),
  ),
});
export type SourceInfo = z.infer<typeof sourceListSchema>["sources"][number];

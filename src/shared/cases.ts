import { z } from "zod";
import { INDICATOR_TYPES, indicatorSchema } from "./indicator";
import { findingSchema } from "./lookup";

export const MOST_CASES = 200;
export const MOST_FINDINGS = 500;
export const MOST_NOTES = 300;
export const MOST_TAGS = 20;
/** Findings in one request. Longer lists are sent in parts. */
export const SAVE_AT_ONCE = 100;
export const LONGEST_RAW = 16 * 1_024;

/** The Admiralty scale. Only the analyst sets these. Blank means not rated. */
export const RELIABILITY = { A: "Completely reliable", B: "Usually reliable", C: "Fairly reliable", D: "Not usually reliable", E: "Unreliable", F: "Cannot be judged" } as const;
export const CREDIBILITY = { 1: "Confirmed by other sources", 2: "Probably true", 3: "Possibly true", 4: "Doubtful", 5: "Improbable", 6: "Cannot be judged" } as const;
export type Reliability = keyof typeof RELIABILITY;
export type Credibility = keyof typeof CREDIBILITY;

const reliability = z.enum(["A", "B", "C", "D", "E", "F"]).nullable();
const credibility = z.literal([1, 2, 3, 4, 5, 6]).nullable();
const RUN_STATUSES = ["ok", "empty", "rate_limited", "unavailable", "not_configured"] as const;

/**
 * Registries whose terms forbid keeping any part of their records.
 * Nominet, read 2026-12-31: "explicitly prohibited from extracting, copying [...] in any form".
 */
const NOT_KEPT = new Set(["rdap.nominet.uk"]);
export const mayKeep = (sourceUrl: string) => URL.canParse(sourceUrl) && !NOT_KEPT.has(new URL(sourceUrl).hostname);

const title = z.string().trim().min(1).max(200);
const description = z.string().trim().max(5_000);
export const newCaseSchema = z.object({ title });
export const caseChangeSchema = z.object({ title, description, status: z.enum(["open", "closed"]) }).partial().refine((change) => Object.keys(change).length > 0);
export type CaseChange = z.infer<typeof caseChangeSchema>;
export const tagsSchema = z.object({ tags: z.array(z.string().trim().toLowerCase().min(1).max(50).regex(/^[^,\n]+$/)).max(MOST_TAGS) });
export const noteSchema = z.object({ body: z.string().trim().min(1).max(10_000), findingId: z.uuid().nullish() });
export const ratingSchema = z.object({ reliability, credibility });
export type Rating = z.infer<typeof ratingSchema>;

const sourceId = z.string().regex(/^[a-z][a-z0-9-]{1,29}$/);
const webAddress = z.string().max(4_000).refine((url) => URL.canParse(url) && new URL(url).protocol === "https:");
const time = z.iso.datetime();
const runSchema = z.object({ sourceId, sourceName: z.string().min(1).max(100), sourceUrl: webAddress.nullable(), status: z.enum(RUN_STATUSES), message: z.string().max(1_000).nullable(), attemptedAt: time });
export type SourceRun = z.infer<typeof runSchema>;
export const saveSchema = z.object({
  indicator: indicatorSchema,
  findings: z.array(findingSchema.extend({ sourceId, title: z.string().min(1).max(300), value: z.string().max(5_000), sourceName: z.string().min(1).max(100), sourceUrl: webAddress, retrievedAt: time })).max(SAVE_AT_ONCE),
  /** What every source that was asked answered, failures included. */
  runs: z.array(runSchema).max(30),
});
export type Save = z.infer<typeof saveSchema>;
export const savedSchema = z.object({ saved: z.int(), already: z.int() });

const summary = z.object({ id: z.string(), title: z.string(), status: z.enum(["open", "closed"]), createdAt: z.string(), updatedAt: z.string() });
export const caseListSchema = z.object({ cases: z.array(summary.extend({ findings: z.int(), tags: z.array(z.string()) })) });
export type CaseSummary = z.infer<typeof caseListSchema>["cases"][number];

const about = { indicatorType: z.enum(INDICATOR_TYPES), indicatorValue: z.string() };
export const caseSchema = summary.extend({
  description: z.string(),
  tags: z.array(z.string()),
  findings: z.array(z.object({ id: z.string(), ...about, title: z.string(), value: z.string(), sourceId: z.string(), sourceName: z.string(), sourceUrl: z.string(), retrievedAt: z.string(), savedAt: z.string(), rawJson: z.string(), reliability, credibility, ratedAt: z.string().nullable() })),
  runs: z.array(z.object({ ...about, ...runSchema.shape, sourceUrl: z.string().nullable() })),
  notes: z.array(z.object({ id: z.string(), findingId: z.string().nullable(), body: z.string(), createdAt: z.string(), updatedAt: z.string() })),
  events: z.array(z.object({ id: z.int(), kind: z.string(), detailJson: z.string(), createdAt: z.string() })),
});
export type Case = z.infer<typeof caseSchema>;
export type SavedFinding = Case["findings"][number];

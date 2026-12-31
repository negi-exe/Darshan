import { z } from "zod";

const slice = z.string().regex(/^\d{14}$/);
const webAddress = z.string().max(2_000).refine((text) => URL.canParse(text) && /^https?:$/.test(new URL(text).protocol));

/** As GDELT gave them. */
export const headlineSchema = z.object({ title: z.string().trim().min(1).max(500), url: webAddress, outlet: z.string().max(200), date: z.string().max(40) });
export type Headline = z.infer<typeof headlineSchema>;

export const saveHeadlinesSchema = z.object({ slice, retrievedAt: z.iso.datetime(), items: z.array(headlineSchema).max(400) });
export type SaveHeadlines = z.infer<typeof saveHeadlinesSchema>;
export const savedSchema = z.object({ saved: z.boolean(), alerts: z.int() });

const day = z.iso.date();
export const archiveRequestSchema = z.object({ text: z.string().trim().max(200), from: day, to: day });
export type ArchiveRequest = z.infer<typeof archiveRequestSchema>;
export const MOST_RESULTS = 200;
export const archiveSchema = z.object({
  results: z.array(headlineSchema.extend({ slice, sourceUrl: z.string(), retrievedAt: z.string() })),
  /** More matched than are shown. */
  more: z.boolean(),
  /** Quarter-hours held in the range asked for. */
  slices: z.int(),
});

export const coverageSchema = z.object({
  /** Quarter-hours of the last day that are saved. */
  recent: z.array(slice),
  slices: z.int(),
  headlines: z.int(),
  oldest: slice.nullable(),
});

const GAL = /\/gal\/(\d{14})\.gal\.json\.gz$/;
/** The quarter-hour of one of GDELT's lists. The list is named one minute after it. */
export function sliceOfList(url: string): string | null {
  const name = GAL.exec(url)?.[1];
  return name ? String(BigInt(name) - 100n) : null;
}
export const sliceTime = (name: string) => Date.parse(name.replace(/^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)$/, "$1-$2-$3T$4:$5:$6Z"));

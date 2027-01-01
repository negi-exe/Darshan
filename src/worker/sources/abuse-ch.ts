import { z } from "zod";
import { unavailable, type AdapterContext } from "./types";

/** What URLhaus and ThreatFox share. Both belong to abuse.ch and take the same key. */
export const ABUSE_CH = {
  requiresKey: "ABUSE_CH_AUTH_KEY",
  keyUrl: "https://auth.abuse.ch/",
  ownerOnly: true,
  cacheTtlSeconds: 6 * 60 * 60,
  minIntervalMs: 0,
  termsUrl: "https://abuse.ch/terms-of-use/",
  limit: "Fair use. No number is published, and heavy use can be paused for up to 72 hours.",
} as const;

/** Numbers come as text in some answers. */
export const number = z.union([z.number(), z.string().regex(/^\d+$/).transform(Number)]);
export const list = z.array(z.string()).nullish().transform((items) => items ?? []);
export const day = (time: string | null | undefined) => time?.slice(0, 10) ?? "";
/** Only the site's own pages, built from a checked number, never an address from the answer. */
export const words = (parts: (string | null | undefined | false)[]) => parts.filter(Boolean).join(", ");

const NOTHING = new Set(["no_result", "no_results"]);

/** Asks one of them. Null when it answered that it knows nothing. */
export async function askAbuseCh<T>({ client, key = "" }: AdapterContext, url: string, body: { type: string; text: string }, schema: z.ZodType<T>, maxBytes = 1_024 * 1_024): Promise<T | null> {
  const answer = await client.getJson({
    url, accept: "application/json", body: body.text, headers: { "Auth-Key": key, "Content-Type": body.type }, maxBytes,
    // URLhaus’s documentation spells it "query_staus" in one answer.
    schema: z.looseObject({ query_status: z.string().optional(), query_staus: z.string().optional() }).refine((found) => found.query_status ?? found.query_staus),
  });
  if (!answer.found) throw unavailable("The source answered with status 404.");
  const status = answer.body.query_status ?? answer.body.query_staus ?? "";
  if (NOTHING.has(status)) return null;
  if (status !== "ok") throw unavailable("The source did not accept this search.");
  const parsed = schema.safeParse(answer.body);
  if (!parsed.success) throw unavailable("The source’s answer has an unexpected format. Its service may have changed.");
  return parsed.data;
}

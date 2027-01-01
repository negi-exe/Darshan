import { z } from "zod";
import { indicatorSchema, type Indicator } from "./indicator";

export const MOST_WATCHED = 25;
export const MOST_LINKS = 60;
export const CHECK_KINDS = ["dns", "certificates", "kev"] as const;
export type CheckKind = (typeof CHECK_KINDS)[number];

/** linksOpen: whether the source's addresses show something in a browser. */
export const CHECKS: Readonly<Record<CheckKind, { label: string; source: string; linksOpen: boolean }>> = {
  dns: { label: "DNS records", source: "Cloudflare DNS", linksOpen: false },
  certificates: { label: "Certificates", source: "Cert Spotter", linksOpen: true },
  kev: { label: "Use by attackers", source: "CISA KEV", linksOpen: true },
};

/** What is checked daily for a kind of search. Nothing for most: no free source reports changes to those. */
export const checksFor = (type: Indicator["type"]): readonly CheckKind[] => (type === "domain" ? ["dns", "certificates"] : type === "cve" ? ["kev"] : []);

/** What a source said, as labels with values. The same shape before and after a change. */
const facts = z.record(z.string(), z.array(z.string()));
export type Facts = z.infer<typeof facts>;

const check = z.object({
  kind: z.enum(CHECK_KINDS),
  triedAt: z.string().nullable(),
  /** Why the newest try failed, or what it could not read. Null when all went well. */
  problem: z.string().nullable(),
  /** The last answer that worked. */
  facts: facts.nullable(),
  /** True while the certificates that already exist are still being read. */
  reading: z.boolean(),
  sourceUrl: z.string().nullable(),
  retrievedAt: z.string().nullable(),
});
export type Check = z.infer<typeof check>;

const item = z.object({ id: z.string(), indicator: indicatorSchema, checks: z.array(check) });
export type WatchedItem = z.infer<typeof item>;

const change = z.object({
  id: z.string(),
  indicator: indicatorSchema,
  kind: z.enum(CHECK_KINDS),
  before: facts,
  after: facts,
  raw: z.unknown(),
  sourceUrl: z.string(),
  beforeAt: z.string(),
  detectedAt: z.string(),
  seen: z.boolean(),
});
export type Change = z.infer<typeof change>;

export const linkSchema = z.object({ title: z.string().trim().min(1).max(120), to: z.string().max(2_100).regex(/^\/(?!\/)/) });
export const newLinksSchema = z.object({ links: z.array(linkSchema).min(1).max(MOST_LINKS) });

/** Changes are the newest 50. unseen counts all of them. */
export const watchlistSchema = z.object({ items: z.array(item), links: z.array(linkSchema), changes: z.array(change), unseen: z.int() });
export type Watchlist = z.infer<typeof watchlistSchema>;

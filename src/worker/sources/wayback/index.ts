import { z } from "zod";
import type { Finding } from "../../../shared/lookup";
import { SourceError, unavailable, type SourceAdapter } from "../types";

// Documentation: https://github.com/internetarchive/wayback/tree/master/wayback-cdx-server
const HOST = "web.archive.org";
const NAME = "Wayback Machine";
const FIELDS = ["timestamp", "original", "mimetype", "statuscode", "digest"] as const;
const MOST_YEARS = 40;

/** The first row names the columns. Nothing saved is an empty list. */
const table = z.array(z.array(z.string()));
const capture = z.tuple([z.string().regex(/^\d{14}$/), z.string(), z.string(), z.string(), z.string()]);

export const wayback: SourceAdapter = {
  id: "wayback",
  name: NAME,
  description: "Saved copies of a site’s front page or of one page: the first of each year, and the newest. Kept by the Internet Archive.",
  accepts: ["domain", "url"],
  hosts: new Set([HOST]),
  cacheTtlSeconds: 24 * 60 * 60,
  minIntervalMs: 5_000,
  timeoutMs: 20_000,
  limit: "No number is published. Darshan leaves 5 seconds between lookups.",
  termsUrl: "https://archive.org/about/terms.php",
  linksOpen: true,

  async lookup({ value }, { client, now }) {
    const retrievedAt = now().toISOString();
    const ask = async (extra: Record<string, string>) => {
      const url = `https://${HOST}/cdx/search/cdx?${new URLSearchParams({ url: value, output: "json", fl: FIELDS.join(","), ...extra }).toString()}`;
      const answer = await client.getJson({ url, accept: "application/json", schema: table });
      if (!answer.found) throw unavailable("The source answered with status 404.");
      const [header, ...rows] = answer.body;
      if (header && header.join() !== FIELDS.join()) throw unavailable("The source’s answer has an unexpected format. Its service may have changed.");
      const parsed = z.array(capture).safeParse(rows);
      if (!parsed.success) throw unavailable("The source’s answer has an unexpected format. Its service may have changed.");
      return parsed.data.map(([timestamp, original, mimetype, statuscode, digest]) => ({ timestamp, original, mimetype, statuscode, digest }));
    };
    // One after the other: the Archive blocks clients that hurry.
    const yearly = await ask({ collapse: "timestamp:4", limit: String(MOST_YEARS) });
    const warnings: string[] = [];
    const latest = yearly.length === 0 ? [] : await ask({ limit: "-1" }).catch((error: unknown) => {
      warnings.push(`The newest copy could not be fetched. ${error instanceof SourceError ? error.failure.message : ""}`.trim());
      return [];
    });

    const finding = (title: string, copy: Awaited<ReturnType<typeof ask>>[number]): Finding => ({
      title: `${title}, ${copy.timestamp.slice(0, 4)}-${copy.timestamp.slice(4, 6)}-${copy.timestamp.slice(6, 8)}`,
      value: `${copy.original}${/^\d{3}$/.test(copy.statuscode) ? `, status ${copy.statuscode}` : ""}`,
      sourceName: NAME,
      // The Archive's copy, never the target.
      sourceUrl: `https://${HOST}/web/${copy.timestamp}/${copy.original}`,
      retrievedAt,
      raw: copy,
    });
    const newest = latest.at(-1);
    const older = yearly.filter(({ timestamp }) => timestamp !== newest?.timestamp).reverse();
    const first = older.at(-1);
    return {
      status: yearly.length > 0 ? "ok" : "empty",
      findings: [...(newest ? [finding("Newest copy", newest)] : []), ...older.map((copy) => finding(copy === first ? "First copy" : "Copy", copy))],
      retrievedAt,
      sourceUrl: `https://${HOST}/web/*/${value}`,
      warnings,
      notes: yearly.length > 0 ? ["“Open at source” shows every copy."] : ["Many sites were never saved, and owners can ask for theirs to be removed."],
    };
  },
};

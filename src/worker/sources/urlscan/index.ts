import { z } from "zod";
import type { Indicator } from "../../../shared/indicator";
import type { Finding } from "../../../shared/lookup";
import { withoutEmails } from "../redact";
import type { SourceAdapter } from "../types";

// Documentation: https://docs.urlscan.io/pages/search-api-reference and https://urlscan.io/docs/search/
// Search only. Darshan must never call the scan API: it visits the target and publishes the result.
const HOST = "urlscan.io";
const NAME = "urlscan.io";
const MOST = 30;

const text = z.string().nullish();
const scan = z.object({
  _id: z.uuid(),
  task: z.object({ url: z.string(), time: z.string() }),
  page: z.object({ url: text, ip: text, asn: text, country: text, server: text, title: text, status: text }),
});
const answerSchema = z.object({ results: z.array(scan), total: z.number(), has_more: z.boolean().optional(), search_date_limit_days: z.number().nullish() });

export const urlscan: SourceAdapter = {
  id: "urlscan",
  name: NAME,
  description: "Past public scans of websites by other people. Darshan only searches, and never asks for a scan.",
  accepts: ["domain", "ip", "url", "hash"],
  forms: ["IPv4", "IPv6", "SHA-256"],
  hosts: new Set([HOST]),
  usesKey: "URLSCAN_API_KEY",
  keyUrl: "https://urlscan.io/user/signup",
  ownerOnly: true,
  cacheTtlSeconds: 6 * 60 * 60,
  minIntervalMs: 0,
  // Searches took 2 to 9 seconds.
  timeoutMs: 20_000,
  quota: { most: 500, days: 1 },
  limit: "500 a day, 100 an hour and 30 a minute without an account. Counted by internet address, which Darshan shares with other Cloudflare users.",
  termsUrl: "https://urlscan.io/terms/",
  linksOpen: true,

  async lookup(input, { client, now, key }) {
    const retrievedAt = now().toISOString();
    const url = new URL(`https://${HOST}/api/v1/search/`);
    url.searchParams.set("q", queryFor(input));
    url.searchParams.set("size", String(MOST));
    const answer = await client.getJson({ url: url.href, accept: "application/json", schema: answerSchema, maxBytes: 1_024 * 1_024, ...(key ? { headers: { "API-Key": key } } : {}) });
    if (!answer.found) return { status: "unavailable", message: "The source answered with status 404.", sourceUrl: url.href };
    const { results, total, has_more: more, search_date_limit_days: days } = answer.body;
    const findings = results.map(({ _id: id, task, page }): Finding => withoutEmails({
      title: `Scan of ${task.time.slice(0, 10)}`,
      value: [page.url && page.url !== task.url ? `${task.url} led to ${page.url}` : task.url, page.ip, page.asn, page.status && `status ${page.status}`, page.title && `titled “${page.title.slice(0, 200)}”`].filter(Boolean).join(", "),
      sourceName: NAME, sourceUrl: `https://${HOST}/result/${id}/`, retrievedAt, raw: { _id: id, task, page },
    }));
    return {
      status: findings.length > 0 ? "ok" : "empty", findings, retrievedAt, sourceUrl: url.href, warnings: [],
      notes: [
        ...(days ? [`This search covers the last ${days} days. urlscan.io holds back older scans without a paid plan.`] : []),
        ...(findings.length > 0 ? ["A scan is not a verdict: it only shows that someone had the page looked at."] : []),
        ...(total > findings.length ? [`${more ? "More than " : ""}${total.toLocaleString("en")} scans match. The newest ${findings.length} are shown.`] : []),
      ],
    };
  },
};

/** In quotes, with the two characters that could end them escaped, so the search cannot add to the query. */
function queryFor({ type, value }: Indicator): string {
  const quoted = `"${value.replace(/["\\]/g, "\\$&")}"`;
  if (type === "domain") return `page.domain:${quoted}`;
  if (type === "ip") return `page.ip:${quoted}`;
  if (type === "hash") return `hash:${quoted}`;
  // The .keyword fields match the whole address. They are not in the documentation, but answered when tried.
  return `page.url.keyword:${quoted} OR task.url.keyword:${quoted}`;
}

import { z } from "zod";
import type { Finding } from "../../../shared/lookup";
import type { SourceClient } from "../http";
import { SourceError, unavailable, type SourceAdapter } from "../types";

// Documentation: https://developers.cloudflare.com/1.1.1.1/encryption/dns-over-https/make-api-requests/dns-json/
const HOST = "cloudflare-dns.com";
const NAME = "Cloudflare DNS";
export const RECORD_TYPES = { A: 1, AAAA: 28, MX: 15, NS: 2, TXT: 16, CAA: 257, SOA: 6 } as const;
export type RecordType = keyof typeof RECORD_TYPES;
export const CNAME = 5;

const NOERROR = 0;
const NXDOMAIN = 3;

const answerSchema = z.object({
  Status: z.int(),
  AD: z.boolean().optional(),
  Answer: z.array(z.object({ name: z.string(), type: z.int(), TTL: z.int(), data: z.string() })).optional(),
});

export const urlFor = (name: string, type: RecordType) => `https://${HOST}/dns-query?${new URLSearchParams({ name, type }).toString()}`;

/** One question. NXDOMAIN is an answer: there is no such name. Every other DNS error is a failure. */
export async function askDns(domain: string, type: RecordType, client: SourceClient) {
  const url = urlFor(domain, type);
  const answer = await client.getJson({ url, accept: "application/dns-json", schema: answerSchema, maxBytes: 128 * 1_024 });
  if (!answer.found) throw unavailable("The source answered with status 404.");
  const { Status: status } = answer.body;
  if (status !== NOERROR && status !== NXDOMAIN) throw unavailable(`DNS error ${RCODES[status] ?? `code ${status}`}.`);
  return { url, status, records: answer.body.Answer ?? [] };
}

export const dns: SourceAdapter = {
  id: "dns",
  name: NAME,
  description: "Current DNS records, asked through Cloudflare’s public resolver.",
  accepts: ["domain"],
  hosts: new Set([HOST]),
  cacheTtlSeconds: 5 * 60,
  minIntervalMs: 0,
  limit: "No number is published. Ordinary use is not limited.",
  termsUrl: "https://developers.cloudflare.com/1.1.1.1/terms-of-use/",
  linksOpen: false,

  async lookup({ value: domain }, { client, now }) {
    const retrievedAt = now().toISOString();
    const types = Object.keys(RECORD_TYPES) as RecordType[];
    const answers = await Promise.allSettled(
      types.map((type) => askDns(domain, type, client)),
    );

    const findings: Finding[] = [];
    const aliases = new Set<string>();
    const failed: { type: RecordType; error: unknown }[] = [];
    answers.forEach((answer, index) => {
      const type = types[index] as RecordType;
      if (answer.status === "rejected") {
        failed.push({ type, error: answer.reason });
        return;
      }
      for (const record of answer.value.records) {
        // Every query for an aliased name repeats the CNAME, so show each one once.
        const isAlias = record.type === CNAME;
        if (!isAlias && record.type !== RECORD_TYPES[type]) continue;
        const key = `${record.name} ${record.data}`;
        if (isAlias && aliases.has(key)) continue;
        if (isAlias) aliases.add(key);
        findings.push({ title: isAlias ? "CNAME" : type, value: record.data, sourceName: NAME, sourceUrl: answer.value.url, retrievedAt, raw: record });
      }
    });

    // Nothing found is only true when every question was answered.
    if (failed.length === types.length || (failed.length > 0 && findings.length === 0)) {
      const errors = failed.map(({ error }) => error);
      throw errors.find((error) => error instanceof SourceError && error.failure.status === "rate_limited") ?? errors[0];
    }
    return {
      status: findings.length > 0 ? "ok" : "empty",
      findings,
      retrievedAt,
      sourceUrl: urlFor(domain, "A"),
      warnings: failed.map(({ type, error }) => `${type} records could not be fetched. ${error instanceof SourceError ? error.failure.message : ""}`.trim()),
      notes: answers.some((answer) => answer.status === "fulfilled" && answer.value.status === NXDOMAIN) ? ["DNS says this name does not exist. It may have expired, or never been registered."] : [],
    };
  },
};

const RCODES: Readonly<Record<number, string>> = { 1: "FORMERR", 2: "SERVFAIL", 4: "NOTIMP", 5: "REFUSED" };

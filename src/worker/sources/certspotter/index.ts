import { z } from "zod";
import { describeCertificates } from "../certificates";
import type { SourceClient } from "../http";
import { unavailable, type SourceAdapter } from "../types";

// Documentation: https://sslmate.com/help/reference/ct_search_api_v1
const HOST = "api.certspotter.com";
const NAME = "Cert Spotter";

const issuances = z.array(z.object({
  id: z.string(),
  // Null for the new Merkle Tree certificates, which appear in 2027.
  cert_sha256: z.string().nullish(),
  dns_names: z.array(z.string()),
  issuer: z.object({ friendly_name: z.string().nullish(), name: z.string() }),
  not_before: z.string(),
  not_after: z.string(),
  revoked: z.boolean().nullish(),
}));

/** Certificates in the order they were found, oldest first. `after` is the id of the last one already read. */
export async function readIssuances(domain: string, client: SourceClient, after?: string) {
  const query = new URLSearchParams([["domain", domain], ["include_subdomains", "true"], ["expand", "dns_names"], ["expand", "issuer"], ...(after ? [["after", after]] : [])]);
  const url = `https://${HOST}/v1/issuances?${query.toString()}`;
  const answer = await client.getJson({ url, accept: "application/json", schema: issuances });
  if (!answer.found) throw unavailable("The source answered with status 404.");
  return { url, list: answer.body };
}

export const certspotter: SourceAdapter = {
  id: "certspotter",
  name: NAME,
  description: "The same certificate logs, read by SSLMate. Asked when crt.sh does not answer, because it allows only about ten lookups an hour.",
  accepts: ["domain"],
  hosts: new Set([HOST]),
  cacheTtlSeconds: 24 * 60 * 60,
  minIntervalMs: 0,
  fallbackFor: "crtsh",
  timeoutMs: 15_000,
  limit: "About 10 an hour without an account. Counted by internet address, which Darshan shares with other Cloudflare users.",
  termsUrl: "https://sslmate.com/ct_search_api/",
  linksOpen: true,

  async lookup({ value: domain }, { client, now }) {
    const retrievedAt = now().toISOString();
    const { url, list } = await readIssuances(domain, client);
    const certificates = list.map(({ id, cert_sha256: sha256, dns_names: names, issuer, not_before: notBefore, not_after: notAfter, revoked }) => ({
      names,
      issuer: `${issuer.friendly_name ?? issuer.name}${revoked ? ", revoked" : ""}`,
      notBefore, notAfter, url,
      raw: { id, sha256, issuer: issuer.name, notBefore, notAfter, revoked },
    }));
    const { status, findings, notes } = describeCertificates(domain, certificates, { name: NAME, url, retrievedAt });
    // One page only: every page counts toward the hourly allowance.
    const full = list.length >= 100 ? [`This source gives ${list.length} certificates at a time, so there may be more.`] : [];
    return { status, findings, notes: [...notes, ...full], retrievedAt, sourceUrl: url, warnings: [] };
  },
};

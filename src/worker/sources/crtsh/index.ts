import { z } from "zod";
import { describeCertificates } from "../certificates";
import { unavailable, type SourceAdapter } from "../types";

// crt.sh has no written documentation. Its operator answers at https://groups.google.com/g/crtsh
const HOST = "crt.sh";
const NAME = "crt.sh";

const rows = z.array(z.object({ id: z.int(), issuer_name: z.string(), common_name: z.string().nullish(), name_value: z.string(), not_before: z.string(), not_after: z.string(), serial_number: z.string() }));

export const crtsh: SourceAdapter = {
  id: "crtsh",
  name: NAME,
  description: "Public logs of the certificates issued for a domain. They often reveal its subdomains. Run by Sectigo and often slow.",
  accepts: ["domain"],
  hosts: new Set([HOST]),
  cacheTtlSeconds: 24 * 60 * 60,
  // Five a minute.
  minIntervalMs: 12_000,
  timeoutMs: 20_000,
  limit: "5 a minute, by a 2023 statement. Darshan leaves 12 seconds between requests.",
  termsUrl: "https://groups.google.com/g/crtsh",
  linksOpen: true,

  async lookup({ value: domain }, { client, now }) {
    const retrievedAt = now().toISOString();
    const page = `https://${HOST}/?${new URLSearchParams({ q: domain, exclude: "expired", deduplicate: "Y" }).toString()}`;
    const answer = await client.getJson({ url: `${page}&output=json`, accept: "application/json", schema: rows, maxBytes: 1_024 * 1_024 });
    if (!answer.found) throw unavailable("The source answered with status 404.");
    const certificates = answer.body.map(({ id, issuer_name: issuer, common_name: common, name_value: names, not_before: notBefore, not_after: notAfter, serial_number: serialNumber }) => ({
      names: [...(common ? [common] : []), ...names.split("\n")],
      issuer: /(?:^|, )O="?([^,"]+)/.exec(issuer)?.[1] ?? issuer,
      notBefore, notAfter,
      url: `https://${HOST}/?id=${id}`,
      raw: { id, issuer, notBefore, notAfter, serialNumber },
    }));
    return { ...describeCertificates(domain, certificates, { name: NAME, url: page, retrievedAt }), retrievedAt, sourceUrl: page, warnings: [] };
  },
};

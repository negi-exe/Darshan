import { z } from "zod";
import type { SourceAdapter } from "../types";

// Documentation: https://internetdb.shodan.io/
const HOST = "internetdb.shodan.io";
const NAME = "Shodan InternetDB";
const MOST = 100;

const host = z.object({ ip: z.string(), ports: z.array(z.int()), hostnames: z.array(z.string()), cpes: z.array(z.string()), tags: z.array(z.string()), vulns: z.array(z.string()) });

export const internetdb: SourceAdapter = {
  id: "internetdb",
  name: NAME,
  description: "Open ports, software and possible vulnerabilities of an address, as Shodan last observed them. Updated once a week.",
  accepts: ["ip"],
  hosts: new Set([HOST]),
  cacheTtlSeconds: 24 * 60 * 60,
  minIntervalMs: 0,
  limit: "No number is published.",
  termsUrl: "https://internetdb.shodan.io/",
  linksOpen: true,

  async lookup({ value: ip }, { client, now }) {
    const retrievedAt = now().toISOString();
    const sourceUrl = `https://${HOST}/${ip}`;
    const answer = await client.getJson({ url: sourceUrl, accept: "application/json", schema: host });
    if (!answer.found) return { status: "empty", findings: [], retrievedAt, sourceUrl, warnings: [], notes: [] };
    const { ports, hostnames, cpes, tags, vulns } = answer.body;
    const finding = (title: string, value: string, raw: unknown) => ({ title: `${title}, last observed`, value, sourceName: NAME, sourceUrl, retrievedAt, raw });
    // Newest CVE first.
    const cves = [...vulns].sort((a, b) => b.localeCompare(a, "en", { numeric: true }));
    const findings = [
      ...(ports.length > 0 ? [finding(ports.length === 1 ? "Open port" : "Open ports", ports.join(", "), { ports })] : []),
      ...hostnames.slice(0, MOST).map((name) => finding("Host name", name, { hostname: name })),
      ...cpes.slice(0, MOST).map((cpe) => finding("Software", cpe, { cpe })),
      ...(tags.length > 0 ? [finding("Tags", tags.join(", "), { tags })] : []),
      ...cves.slice(0, MOST).map((cve) => finding("Possible vulnerability", cve, { vuln: cve })),
    ];
    const cut = [["host names", hostnames], ["software entries", cpes], ["vulnerabilities", cves]] as const;
    return {
      status: findings.length > 0 ? "ok" : "empty",
      findings, retrievedAt, sourceUrl, warnings: [],
      notes: [
        "Shodan updates this once a week, so it may have changed since.",
        ...(cves.length > 0 ? ["A vulnerability listed here is a lead to check. It does not prove that this address is open to it."] : []),
        ...cut.filter(([, list]) => list.length > MOST).map(([what, list]) => `${list.length.toLocaleString("en")} ${what} were found. ${MOST} are shown.`),
      ],
    };
  },
};

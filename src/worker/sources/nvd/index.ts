import { z } from "zod";
import type { SourceAdapter } from "../types";

// Documentation: https://nvd.nist.gov/developers/vulnerabilities
const HOST = "services.nvd.nist.gov";
const NAME = "NVD";

const metric = z.array(z.object({ type: z.string(), cvssData: z.object({ version: z.string(), baseScore: z.number(), vectorString: z.string(), baseSeverity: z.string().optional() }) })).optional();
const answerSchema = z.object({
  vulnerabilities: z.array(z.object({
    cve: z.object({
      id: z.string(), published: z.string(), lastModified: z.string(), vulnStatus: z.string().optional(),
      descriptions: z.array(z.object({ lang: z.string(), value: z.string() })),
      metrics: z.object({ cvssMetricV40: metric, cvssMetricV31: metric, cvssMetricV30: metric, cvssMetricV2: metric }).optional(),
      weaknesses: z.array(z.object({ description: z.array(z.object({ value: z.string() })) })).optional(),
    }),
  })),
});

export const nvd: SourceAdapter = {
  id: "nvd",
  name: NAME,
  description: "The US National Vulnerability Database. This product uses the NVD API but is not endorsed or certified by the NVD.",
  accepts: ["cve"],
  hosts: new Set([HOST]),
  cacheTtlSeconds: 12 * 60 * 60,
  minIntervalMs: 0,
  limit: "5 in 30 seconds. Counted by internet address, which Darshan shares with other Cloudflare users.",
  termsUrl: "https://nvd.nist.gov/developers/terms-of-use",
  linksOpen: true,

  async lookup({ value }, { client, now }) {
    const retrievedAt = now().toISOString();
    const url = `https://${HOST}/rest/json/cves/2.0?${new URLSearchParams({ cveId: value }).toString()}`;
    const answer = await client.getJson({ url, accept: "application/json", schema: answerSchema });
    const cve = answer.found ? answer.body.vulnerabilities[0]?.cve : undefined;
    const finding = (title: string, text: string, raw: unknown) => ({ title, value: text, sourceName: NAME, sourceUrl: url, retrievedAt, raw });
    const metrics = cve?.metrics;
    const scores = metrics?.cvssMetricV40 ?? metrics?.cvssMetricV31 ?? metrics?.cvssMetricV30 ?? metrics?.cvssMetricV2;
    const score = scores?.find(({ type }) => type === "Primary") ?? scores?.[0];
    const description = cve?.descriptions.find(({ lang }) => lang === "en")?.value;
    const weaknesses = [...new Set((cve?.weaknesses ?? []).flatMap((entry) => entry.description.map((part) => part.value)))].filter((text) => text.startsWith("CWE-"));
    return {
      status: cve ? "ok" : "empty",
      findings: cve ? [
        ...(description ? [finding("Description", description, { descriptions: description })] : []),
        ...(score ? [finding("Severity if attacked", `${score.cvssData.baseScore} of 10${score.cvssData.baseSeverity ? `, ${score.cvssData.baseSeverity.toLowerCase()}` : ""} (CVSS ${score.cvssData.version})`, score)] : []),
        ...(weaknesses.length > 0 ? [finding("Kind of weakness", weaknesses.join(", "), cve.weaknesses)] : []),
        finding("Published", cve.published.slice(0, 10), { published: cve.published, vulnStatus: cve.vulnStatus }),
        finding("Last changed", cve.lastModified.slice(0, 10), { lastModified: cve.lastModified }),
      ] : [],
      retrievedAt, sourceUrl: url, warnings: [],
      notes: cve ? (score ? [] : ["No severity has been set yet."]) : ["NVD has no entry for this number."],
    };
  },
};

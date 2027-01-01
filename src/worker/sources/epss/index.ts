import { z } from "zod";
import type { SourceAdapter } from "../types";

// Documentation: https://api.first.org/epss/
const HOST = "api.first.org";
const NAME = "FIRST EPSS";

const answerSchema = z.object({
  data: z.array(z.object({ cve: z.string(), epss: z.coerce.number().min(0).max(1), percentile: z.coerce.number().min(0).max(1), date: z.string() })),
});
const percent = (value: number) => `${(value * 100).toFixed(value < 0.1 || value > 0.99 ? 2 : 0)}%`;

export const epss: SourceAdapter = {
  id: "epss",
  name: NAME,
  description: "A model’s estimate of how likely attacks on this vulnerability are in the next 30 days. It says nothing about the harm.",
  accepts: ["cve"],
  hosts: new Set([HOST]),
  cacheTtlSeconds: 12 * 60 * 60,
  minIntervalMs: 0,
  limit: "No number is published.",
  termsUrl: "https://www.first.org/epss/",
  linksOpen: true,

  async lookup({ value: cve }, { client, now }) {
    const retrievedAt = now().toISOString();
    const url = `https://${HOST}/data/v1/epss?${new URLSearchParams({ cve }).toString()}`;
    const answer = await client.getJson({ url, accept: "application/json", schema: answerSchema });
    const row = answer.found ? answer.body.data.find((entry) => entry.cve === cve) : undefined;
    const finding = { sourceName: NAME, sourceUrl: url, retrievedAt, raw: row };
    return {
      status: row ? "ok" : "empty",
      findings: row ? [
        { title: "Chance of attacks in 30 days", value: percent(row.epss), ...finding },
        { title: "Compared with other vulnerabilities", value: `Higher than ${percent(row.percentile)} of them`, ...finding },
        { title: "Date of the estimate", value: row.date, ...finding },
      ] : [],
      retrievedAt,
      sourceUrl: url,
      warnings: [],
      notes: row ? [] : ["There is no estimate for this number. It may be too new, rejected or mistyped."],
    };
  },
};

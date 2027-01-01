import { z } from "zod";
import type { Finding } from "../../../shared/lookup";
import type { SourceAdapter } from "../types";

// Documentation: https://docs.greynoise.io/docs/using-the-greynoise-community-api
const HOST = "api.greynoise.io";
const NAME = "GreyNoise";

const answerSchema = z.object({ noise: z.boolean(), riot: z.boolean(), classification: z.string().optional(), name: z.string().optional(), last_seen: z.string().optional() });

export const greynoise: SourceAdapter = {
  id: "greynoise",
  name: NAME,
  description: "Whether an address has been seen scanning the whole internet, or belongs to a common service.",
  accepts: ["ip"],
  forms: ["IPv4"],
  hosts: new Set([HOST]),
  cacheTtlSeconds: 3 * 24 * 60 * 60,
  minIntervalMs: 0,
  manualOnly: true,
  ownerOnly: true,
  quota: { most: 25, days: 7 },
  limit: "25 a week without an account, by what its answers said on 2027-01-01. Counted by internet address, which Darshan shares with other Cloudflare users.",
  termsUrl: "https://www.greynoise.io/terms",
  linksOpen: true,

  async lookup({ value: ip }, { client, now }) {
    const retrievedAt = now().toISOString();
    const sourceUrl = `https://viz.greynoise.io/ip/${ip}`;
    const answer = await client.getJson({ url: `https://${HOST}/v3/community/${ip}`, accept: "application/json", schema: answerSchema });
    // It answers 404 for an address it has not seen.
    if (!answer.found) return { status: "empty", findings: [], retrievedAt, sourceUrl, warnings: [], notes: ["GreyNoise has not seen this address scanning the internet, and does not know it as a common service."] };
    const { noise, riot, classification, name, last_seen: lastSeen } = answer.body;
    const finding = (title: string, value: string, raw: unknown): Finding => ({ title, value, sourceName: NAME, sourceUrl, retrievedAt, raw });
    return {
      status: "ok", retrievedAt, sourceUrl, warnings: [],
      findings: [
        finding("Scans the internet", noise ? "Yes" : "Not seen doing so", { noise }),
        finding("Common service", riot ? "Yes" : "Not known as one", { riot }),
        ...(name && name !== "unknown" ? [finding("Run by", name, { name })] : []),
        ...(classification ? [finding("GreyNoise’s label", classification, { classification })] : []),
        ...(lastSeen ? [finding("Last seen", lastSeen, { last_seen: lastSeen })] : []),
      ],
      notes: noise ? ["An address that scans everyone is probably not singling you out."] : [],
    };
  },
};

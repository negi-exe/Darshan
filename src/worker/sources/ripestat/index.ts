import { z } from "zod";
import type { Finding, SourceAnswer } from "../../../shared/lookup";
import type { SourceClient } from "../http";
import { SourceError, unavailable, type SourceAdapter } from "../types";

// Documentation: https://stat.ripe.net/docs/data-api/ripestat-data-api
const HOST = "stat.ripe.net";
const NAME = "RIPEstat";
const MOST_PREFIXES = 100;
const MOST_NEIGHBOURS = 15;
const MOST_ORIGINS = 3;

const wrap = <T extends z.ZodType>(data: T) => z.object({ status: z.literal("ok"), data });
const network = wrap(z.object({ asns: z.array(z.string().regex(/^\d+$/)), prefix: z.string() }));
const reverse = wrap(z.object({ result: z.array(z.string()).nullable() }));
const overview = wrap(z.object({ holder: z.string().nullable(), announced: z.boolean() }));
const prefixes = wrap(z.object({ prefixes: z.array(z.object({ prefix: z.string() })) }));
const neighbours = wrap(z.object({ neighbours: z.array(z.object({ asn: z.int(), type: z.string(), power: z.number(), v4_peers: z.number(), v6_peers: z.number() })) }));

const urlFor = (call: string, resource: string) => `https://${HOST}/data/${call}/data.json?${new URLSearchParams({ resource, sourceapp: "osint-workbench" }).toString()}`;

async function read<T>(client: SourceClient, call: string, resource: string, schema: z.ZodType<T>): Promise<{ data: T; url: string }> {
  const url = urlFor(call, resource);
  const answer = await client.getJson({ url, accept: "application/json", schema, maxBytes: 1_024 * 1_024 });
  if (!answer.found) throw unavailable("The source answered with status 404.");
  return { data: answer.body, url };
}

/** Only the network's short name. The rest of the text is who registered it, which can be a person. */
const shortName = (holder: string | null) => holder?.trim().split(/\s+/)[0] ?? "";
const reason = (error: unknown) => (error instanceof SourceError ? error.failure.message : "");

export const ripestat: SourceAdapter = {
  id: "ripestat",
  name: NAME,
  description: "How the internet reaches an address or network: the announced range, its AS number, neighbours and reverse DNS. Run by RIPE NCC.",
  accepts: ["ip", "asn"],
  hosts: new Set([HOST]),
  cacheTtlSeconds: 6 * 60 * 60,
  minIntervalMs: 0,
  timeoutMs: 15_000,
  limit: "None up to 1,000 a day. 8 at a time.",
  termsUrl: "https://www.ripe.net/about-us/legal/ripestat-service-terms-and-conditions/",
  linksOpen: true,

  async lookup({ type, value }, { client, now }) {
    const retrievedAt = now().toISOString();
    const finding = (title: string, text: string, sourceUrl: string, raw: unknown): Finding => ({ title, value: text, sourceName: NAME, sourceUrl, retrievedAt, raw });
    const findings: Finding[] = [];
    const notes: string[] = [];
    const warnings: string[] = [];
    const finish = (call: string): SourceAnswer => ({ status: findings.length > 0 ? "ok" : "empty", findings, retrievedAt, sourceUrl: urlFor(call, value), warnings, notes });

    if (type === "ip") {
      const [route, names] = await Promise.allSettled([read(client, "network-info", value, network), read(client, "reverse-dns-ip", value, reverse)]);
      // Without the route there is no answer worth calling one.
      if (route.status === "rejected") throw route.reason;
      const { asns, prefix } = route.value.data.data;
      if (prefix) findings.push(finding("Announced range", prefix, route.value.url, { prefix, asns }));
      else notes.push("No network announces this address now.");
      const origins = asns.slice(0, MOST_ORIGINS);
      const owners = await Promise.allSettled(origins.map((asn) => read(client, "as-overview", `AS${asn}`, overview)));
      owners.forEach((owner, index) => {
        const asn = `AS${origins[index] ?? ""}`;
        const known = owner.status === "fulfilled" ? shortName(owner.value.data.data.holder) : "";
        findings.push(finding("Announced by", known ? `${asn}, ${known}` : asn, owner.status === "fulfilled" ? owner.value.url : route.value.url, { asn, name: known || null }));
        if (owner.status === "rejected") warnings.push(`The name of ${asn} could not be fetched. ${reason(owner.reason)}`.trim());
      });
      if (names.status === "rejected") warnings.push(`Reverse DNS could not be fetched. ${reason(names.reason)}`.trim());
      else for (const name of names.value.data.data.result ?? []) findings.push(finding("Reverse DNS", name, names.value.url, { name }));
      return finish("network-info");
    }

    const [about, ranges, near] = await Promise.allSettled([read(client, "as-overview", value, overview), read(client, "announced-prefixes", value, prefixes), read(client, "asn-neighbours", value, neighbours)]);
    if (about.status === "rejected") throw about.reason;
    const { holder, announced } = about.value.data.data;
    if (holder) findings.push(finding("Network name", shortName(holder), about.value.url, { name: shortName(holder), announced }));
    if (!announced) notes.push("This network announces no addresses now.");
    if (ranges.status === "rejected") warnings.push(`Announced ranges could not be fetched. ${reason(ranges.reason)}`.trim());
    else {
      const list = ranges.value.data.data.prefixes.map(({ prefix }) => prefix);
      if (list.length > MOST_PREFIXES) notes.push(`${list.length.toLocaleString("en")} ranges are announced. ${MOST_PREFIXES} are shown.`);
      for (const prefix of list.slice(0, MOST_PREFIXES)) findings.push(finding("Announced range", prefix, ranges.value.url, { prefix }));
    }
    if (near.status === "rejected") warnings.push(`Neighbours could not be fetched. ${reason(near.reason)}`.trim());
    else {
      const { neighbours: list } = near.value.data.data;
      if (announced && list.length === 0) notes.push("The source listed no neighbours for this network, though it announces addresses. It may not have them yet.");
      for (const [side, title] of [["left", "Neighbour before it"], ["right", "Neighbour after it"]] as const) {
        const seen = list.filter((entry) => entry.type === side).sort((a, b) => b.power - a.power);
        if (seen.length > MOST_NEIGHBOURS) notes.push(`${title}: ${seen.length.toLocaleString("en")} were seen. The ${MOST_NEIGHBOURS} seen most are shown.`);
        for (const entry of seen.slice(0, MOST_NEIGHBOURS)) findings.push(finding(title, `AS${entry.asn}`, near.value.url, entry));
      }
      if (list.length > 0) notes.push("A neighbour before it on the route often carries its traffic. One after it is often a customer.");
    }
    return finish("as-overview");
  },
};

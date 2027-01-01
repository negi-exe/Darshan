import { z } from "zod";
import type { Indicator } from "../../../shared/indicator";
import type { Finding } from "../../../shared/lookup";
import { ABUSE_CH, askAbuseCh, day, list, number, words } from "../abuse-ch";
import { withoutEmails } from "../redact";
import type { SourceAdapter } from "../types";

// Documentation: https://threatfox.abuse.ch/api/
const HOST = "threatfox-api.abuse.ch";
const SITE = "https://threatfox.abuse.ch";
const NAME = "ThreatFox";
const MOST = 50;

const text = z.string().nullish();
// `reporter` and `reference` are left out on purpose: they name people.
const ioc = z.object({ id: number, ioc: z.string(), ioc_type: text, threat_type: text, threat_type_desc: text, malware_printable: text, confidence_level: number.nullish(), first_seen: text, last_seen: text, tags: list });
const answer = z.object({ data: z.array(ioc) });

const KINDS: Readonly<Record<string, string>> = { botnet_cc: "Malware control server", payload_delivery: "Malware delivery", payload: "Malware file", cc_skimming: "Card skimming" };

export const threatfox: SourceAdapter = {
  ...ABUSE_CH,
  id: "threatfox",
  name: NAME,
  description: "Addresses and files tied to named malware in the last six months, as reported to abuse.ch.",
  accepts: ["domain", "ip", "url", "hash"],
  forms: ["IPv4", "MD5", "SHA-256"],
  hosts: new Set([HOST]),
  linksOpen: true,

  async lookup(input, context) {
    const retrievedAt = context.now().toISOString();
    const sourceUrl = `${SITE}/browse.php?search=${encodeURIComponent(`${input.type === "hash" ? "hash" : "ioc"}:${input.value}`)}`;
    const query = input.type === "hash" ? { query: "search_hash", hash: input.value } : { query: "search_ioc", search_term: input.value, exact_match: input.type === "url" };
    const found = await askAbuseCh(context, `https://${HOST}/api/v1/`, { type: "application/json", text: JSON.stringify(query) }, answer);
    // Its search also matches parts of words, such as notexample.com for example.com.
    const matching = (found?.data ?? []).filter(({ ioc: value }) => input.type === "url" || input.type === "hash" || isAbout(value, input)).sort((a, b) => (b.first_seen ?? "").localeCompare(a.first_seen ?? ""));
    const findings = matching.slice(0, MOST).map((item): Finding => withoutEmails({
      title: KINDS[item.threat_type ?? ""] ?? "Indicator",
      value: words([item.ioc, item.malware_printable, typeof item.confidence_level === "number" && `ThreatFox is ${item.confidence_level}% confident`, item.first_seen && `first seen ${day(item.first_seen)}`, item.last_seen && `last seen ${day(item.last_seen)}`]),
      sourceName: NAME, sourceUrl: `${SITE}/ioc/${item.id}/`, retrievedAt, raw: item,
    }));
    return {
      status: findings.length > 0 ? "ok" : "empty", findings, retrievedAt, sourceUrl, warnings: [],
      notes: [
        "ThreatFox drops entries after six months, so older ones are not shown.",
        ...(matching.length > MOST ? [`${matching.length} entries match. The newest ${MOST} are shown.`] : []),
      ],
    };
  },
};

/** An entry is an address, a name, or either with a port or a path around it. */
function isAbout(value: string, { type, value: wanted }: Indicator): boolean {
  const address = value.includes("://") ? value : `http://${value}`;
  if (!URL.canParse(address)) return false;
  const { hostname } = new URL(address);
  return hostname === wanted || (type === "domain" && hostname.endsWith(`.${wanted}`));
}

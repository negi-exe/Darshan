import { inPrefix, parseIp } from "../../../shared/ip";
import data from "./servers.json";

const domains: Readonly<Record<string, number>> = data.domains;
const networks = data.networks as [cidr: string, server: number][];
const asns = data.asns as [range: string, server: number][];
const serverUrl = (index: number | undefined) => (index === undefined ? null : (data.servers[index] ?? null));

/** Every registry IANA lists. Fixed when the app is built. */
export const RDAP_HOSTS: ReadonlySet<string> = new Set(data.servers.map((url) => new URL(url).hostname));

/** The registry for a domain. The longest matching ending wins (RFC 9224). */
export function serverForDomain(domain: string): string | null {
  const labels = domain.split(".");
  for (let start = 1; start < labels.length; start++) {
    const suffix = labels.slice(start).join(".");
    if (Object.hasOwn(domains, suffix)) return serverUrl(domains[suffix]);
  }
  return null;
}

export function serverForIp(address: string): string | null {
  const ip = parseIp(address);
  if (!ip) return null;
  let best: { length: number; server: number } | undefined;
  for (const [cidr, server] of networks) {
    if (cidr.includes(":") !== (ip.version === 6)) continue;
    const [text = "", bits] = cidr.split("/");
    const length = Number(bits);
    if (best && best.length >= length) continue;
    const base = parseIp(text);
    if (base && inPrefix(ip, base.number, length)) best = { length, server };
  }
  return serverUrl(best?.server);
}

export function serverForAsn(asn: string): string | null {
  const number = Number(asn.slice(2));
  const match = asns.find(([range]) => {
    const [first, last = first] = range.split("-").map(Number);
    return first !== undefined && last !== undefined && number >= first && number <= last;
  });
  return serverUrl(match?.[1]);
}

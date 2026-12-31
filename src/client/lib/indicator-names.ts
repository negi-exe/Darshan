import { describeHash, type Indicator } from "../../shared/indicator";

const NAMES = { domain: "Domain", ip: "IP address", asn: "AS number", url: "URL", hash: "File hash", cve: "CVE", org: "Organization" } as const;

export function describeType({ type, value }: Indicator): string {
  if (type === "ip") return value.includes(":") ? "IPv6 address" : "IPv4 address";
  if (type === "hash") return `${describeHash(value)} hash`;
  return NAMES[type];
}

export const typeName = (type: Indicator["type"]) => NAMES[type];

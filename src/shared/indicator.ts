import { z } from "zod";
import { parseIp, reservedUse } from "./ip";

export const INDICATOR_TYPES = ["domain", "ip", "asn", "url", "hash", "cve", "org"] as const;
export const indicatorSchema = z.object({ type: z.enum(INDICATOR_TYPES), value: z.string().min(1).max(2_048) });
export type Indicator = z.infer<typeof indicatorSchema>;
export type IndicatorType = Indicator["type"];

export type Detection = { ok: true; indicator: Indicator } | { ok: false; message: string };

const MAX_LENGTH = 2_048;
const HASH_NAMES: Readonly<Record<number, string>> = { 32: "MD5", 40: "SHA-1", 64: "SHA-256", 128: "SHA-512" };

// Names that never exist on the public internet (RFC 6761, RFC 6762, RFC 7686 and ICANN's .internal).
const NON_PUBLIC_SUFFIXES = ["localhost", "local", "internal", "home.arpa", "lan", "corp", "home", "test", "invalid", "example", "onion"];

const found = (type: IndicatorType, value: string): Detection => ({ ok: true, indicator: { type, value } });
const refused = (message: string): Detection => ({ ok: false, message });

/** Undoes the usual ways of making an indicator unclickable, such as hxxps://example[.]com. */
export function refang(input: string): string {
  return input
    .trim()
    .replace(/^[<"'“‘`]+|[>"'”’`,;]+$/gu, "")
    .replace(/^h(?:xx|tt|\*\*)p(s?)(?=\[?:)/i, "http$1")
    .replace(/\[:\/\/\]/g, "://")
    .replace(/\[:\]/g, ":")
    .replace(/\s*[[({]\s*(?:\.|dot)\s*[\])}]\s*/gi, ".")
    .replace(/\[\/\]/g, "/")
    .trim();
}

/** Works out what the analyst typed. The Worker runs this again on what the browser sends. */
export function detectIndicator(input: string): Detection {
  // eslint-disable-next-line no-control-regex -- control characters are exactly what is being refused
  if (/[\u0000-\u0008\u000b-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2060\ufeff]/u.test(input.trim())) {
    return refused("That contains hidden characters. Type it instead of pasting it.");
  }
  if (input.length > MAX_LENGTH) return refused(`That is too long. The limit is ${MAX_LENGTH} characters.`);
  const text = refang(input);
  if (!text) return refused("Enter something to look up.");

  const cve = /^CVE[-\s](\d{4})[-\s](\d{4,19})$/i.exec(text);
  if (cve) return found("cve", `CVE-${cve[1] ?? ""}-${cve[2] ?? ""}`);
  if (/^CVE[-\s]/i.test(text)) return refused("A CVE looks like CVE-2024-3094.");

  const asn = /^ASN?[:\s]?(\d{1,12})$/i.exec(text);
  if (asn) return detectAsn(Number(asn[1]));

  if (/^[0-9a-f]+$/i.test(text) && text.length in HASH_NAMES) return found("hash", text.toLowerCase());

  if (/^https?:\/\//i.test(text)) return detectUrl(text);
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) return refused("Only http and https addresses can be looked up.");
  if (/^[^\s@]+@[^\s@]+$/.test(text)) return refused("That looks like an email address. Darshan does not look up people.");

  const cidr = /^(.+)\/\d{1,3}$/.exec(text);
  if (cidr?.[1] && parseIp(cidr[1])) return refused("Address ranges can’t be looked up yet. Enter one address from the range.");

  const unbracketed = /^\[([^\]]+)\](?::\d{1,5})?$/.exec(text)?.[1];
  if (unbracketed ?? /^[0-9a-f:.]*:[0-9a-f:.]*:[0-9a-f:.]*(?:%\w+)?$/i.test(text)) return detectIp(unbracketed ?? text);

  const host = text.replace(/:\d{1,5}$/, "");
  if (/^[\d.]+$/.test(host) && host.includes(".")) return detectIp(host);
  if (!/\s/.test(text)) {
    if (/^[^/]+\.[^/]+\//.test(text)) return refused("To look up a page address, include http:// or https:// at the start.");
    if (/[.。．｡]/u.test(host)) return detectDomain(host);
    if (host.toLowerCase() === "localhost") return detectDomain(host);
  }
  return detectOrganization(text);
}

export function describeHash(value: string): string {
  return HASH_NAMES[value.length] ?? "Hash";
}

/** The domain or IP address inside a URL, so it can be looked up by itself. */
export function hostOf(url: string): Indicator | null {
  const { hostname } = new URL(url);
  const host = detectIndicator(hostname);
  return host.ok && (host.indicator.type === "domain" || host.indicator.type === "ip") ? host.indicator : null;
}

function detectAsn(number: number): Detection {
  if (number > 4_294_967_295) return refused("AS numbers go up to 4294967295.");
  // RFC 6996 private use, RFC 5398 documentation, and numbers that are never assigned.
  const isPrivate = (number >= 64_512 && number <= 65_534) || (number >= 4_200_000_000 && number <= 4_294_967_294);
  if (isPrivate) return refused(`AS${number} is for private use, so public sources know nothing about it.`);
  if (number === 0 || number === 23_456 || (number >= 64_496 && number <= 65_551) || number === 4_294_967_295) {
    return refused(`AS${number} is reserved, so it belongs to nobody.`);
  }
  return found("asn", `AS${number}`);
}

function detectIp(text: string): Detection {
  const ip = parseIp(text);
  if (!ip) return refused("That is not a valid IP address.");
  const use = reservedUse(ip);
  if (use) return refused(`${ip.text} is reserved for ${use}. It is not a public address, so public sources know nothing about it.`);
  return found("ip", ip.text);
}

function detectDomain(text: string): Detection {
  const invalid = refused("That is not a valid domain name.");
  // Checked before the URL parser, which would treat these as part of a longer address.
  if (/[/\\?#@:%[\]]/.test(text)) return invalid;
  let host: string;
  try {
    // Converts international names to their xn-- form.
    host = new URL(`http://${text}/`).hostname.replace(/\.$/, "");
  } catch {
    return invalid;
  }
  const labels = host.split(".");
  const suffix = NON_PUBLIC_SUFFIXES.find((name) => host === name || host.endsWith(`.${name}`));
  if (suffix) return refused(`Names ending in .${suffix} are for private or special use, so public sources know nothing about them.`);
  // The URL parser turns names such as 0x7f.1 into IP addresses. Those are not domains.
  if (labels.length < 2 || host.length > 253 || /^\d+$/.test(labels.at(-1) ?? "")) return invalid;
  if (!labels.every((label) => /^[a-z0-9_](?:[a-z0-9_-]{0,61}[a-z0-9_])?$/.test(label))) return invalid;
  return found("domain", host);
}

function detectUrl(text: string): Detection {
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return refused("That is not a valid web address.");
  }
  const bare = url.hostname.replace(/^\[|\]$/g, "");
  const ip = parseIp(bare);
  const host = ip ? detectIp(bare) : detectDomain(bare);
  if (!host.ok) return host;
  // A user name or password in an address may belong to a real person, and sources never see the fragment.
  url.username = "";
  url.password = "";
  url.hash = "";
  return found("url", url.href);
}

function detectOrganization(text: string): Detection {
  const name = text.replace(/\s+/g, " ");
  if (name.length < 2 || name.length > 200 || !/\p{L}/u.test(name)) {
    return refused("Enter a domain, IP address, AS number, URL, file hash, CVE or organization name.");
  }
  return found("org", name);
}

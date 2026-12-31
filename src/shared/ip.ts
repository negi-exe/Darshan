/** IP parsing and the reserved ranges, shared by the search box and the Worker. */

export interface ParsedIp {
  version: 4 | 6;
  /** Canonical text: dotted decimal, or RFC 5952 for IPv6. */
  text: string;
  number: bigint;
}

export function parseIp(input: string): ParsedIp | null {
  return input.includes(":") ? parseV6(input) : parseV4(input);
}

function parseV4(input: string): ParsedIp | null {
  const parts = input.split(".");
  if (parts.length !== 4) return null;
  let number = 0n;
  for (const part of parts) {
    // No leading zeros: some software reads 010 as octal, so the address would be ambiguous.
    if (!/^(0|[1-9]\d{0,2})$/.test(part) || Number(part) > 255) return null;
    number = number * 256n + BigInt(part);
  }
  return { version: 4, text: input, number };
}

function parseV6(input: string): ParsedIp | null {
  if (!/^[0-9a-f:.]{2,45}$/i.test(input)) return null;
  let text: string;
  try {
    // The URL parser validates and shortens IPv6 the same way in browsers and Workers.
    text = new URL(`http://[${input}]/`).hostname.slice(1, -1);
  } catch {
    return null;
  }
  const [head = "", tail] = text.split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const groups = tail === undefined ? left : [...left, ...Array<string>(8 - left.length - right.length).fill("0"), ...right];
  const number = groups.reduce((sum, group) => sum * 65_536n + BigInt(`0x${group}`), 0n);

  // ::ffff:a.b.c.d is an IPv4 address written as IPv6.
  if (number >> 32n === 0xffffn) {
    const v4 = number & 0xffff_ffffn;
    return { version: 4, text: [24n, 16n, 8n, 0n].map((shift) => String((v4 >> shift) & 255n)).join("."), number: v4 };
  }
  return { version: 6, text, number };
}

export function inPrefix(ip: ParsedIp, base: bigint, length: number): boolean {
  const shift = BigInt((ip.version === 4 ? 32 : 128) - length);
  return ip.number >> shift === base >> shift;
}

const PRIVATE = "a private network";
const DOCS = "documentation examples";
const RESERVED: readonly (readonly [cidr: string, use: string])[] = [
  ["0.0.0.0/8", "“this network”"],
  ["10.0.0.0/8", PRIVATE],
  ["100.64.0.0/10", "carrier-grade NAT"],
  ["127.0.0.0/8", "loopback, your own computer"],
  ["169.254.0.0/16", "link-local addresses"],
  ["172.16.0.0/12", PRIVATE],
  ["192.0.0.0/24", "protocol assignments"],
  ["192.0.2.0/24", DOCS],
  ["192.168.0.0/16", PRIVATE],
  ["198.18.0.0/15", "network testing"],
  ["198.51.100.0/24", DOCS],
  ["203.0.113.0/24", DOCS],
  ["224.0.0.0/4", "multicast"],
  ["240.0.0.0/4", "future use or broadcast"],
  ["::/128", "“no address”"],
  ["::1/128", "loopback, your own computer"],
  ["fc00::/7", PRIVATE],
  ["fe80::/10", "link-local addresses"],
  ["ff00::/8", "multicast"],
  ["2001::/32", "Teredo tunnelling"],
  ["2001:2::/48", "network testing"],
  ["2001:10::/28", "cryptographic identifiers"],
  ["2001:20::/28", "cryptographic identifiers"],
  ["2001:db8::/32", DOCS],
  ["2002::/16", "6to4 tunnelling"],
  ["3fff::/20", DOCS],
];

const ranges = RESERVED.map(([cidr, use]) => {
  const [address = "", length] = cidr.split("/");
  const ip = parseIp(address);
  if (!ip) throw new Error(`Bad range ${cidr}`);
  return { version: ip.version, base: ip.number, length: Number(length), use };
});

/** What a non-public address is set aside for, or null when the address is public. */
export function reservedUse(ip: ParsedIp): string | null {
  const range = ranges.find(({ version, base, length }) => version === ip.version && inPrefix(ip, base, length));
  if (range) return range.use;
  // Only 2000::/3 has been given out for public use.
  return ip.version === 6 && ip.number >> 125n !== 1n ? "special or future use" : null;
}

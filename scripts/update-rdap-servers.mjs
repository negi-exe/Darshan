// Rebuilds src/worker/sources/rdap/servers.json from IANA's RDAP bootstrap files (RFC 9224).
// The result is committed, so the Worker's list of allowed hostnames is fixed and reviewable.
import { writeFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";

const BASE = "https://data.iana.org/rdap/";
const file = z.object({
  version: z.literal("1.0"),
  publication: z.string(),
  services: z.array(z.tuple([z.array(z.string()), z.array(z.string())])),
});

/** @param {string} name */
async function load(name) {
  const response = await fetch(BASE + name);
  if (!response.ok) throw new Error(`${name}: status ${response.status}`);
  return file.parse(await response.json());
}

/** @type {string[]} */
const servers = [];
let skipped = 0;

/** Entry to server number. Entries with no plain https server are left out. @param {z.infer<typeof file>} data */
function index(data) {
  /** @type {[string, number][]} */
  const entries = [];
  for (const [names, urls] of data.services) {
    const url = urls.map((text) => new URL(text)).find((u) => u.protocol === "https:" && !u.port && !u.username && !u.search);
    if (!url) {
      skipped += names.length;
      continue;
    }
    const base = url.href.endsWith("/") ? url.href : `${url.href}/`;
    let number = servers.indexOf(base);
    if (number < 0) number = servers.push(base) - 1;
    for (const name of names) entries.push([name.toLowerCase(), number]);
  }
  return entries;
}

const [dns, ipv4, ipv6, asn] = await Promise.all(["dns.json", "ipv4.json", "ipv6.json", "asn.json"].map(load));
if (!dns || !ipv4 || !ipv6 || !asn) throw new Error("A file is missing.");
const result = {
  source: BASE,
  published: { dns: dns.publication, ipv4: ipv4.publication, ipv6: ipv6.publication, asn: asn.publication },
  domains: Object.fromEntries(index(dns).sort(([a], [b]) => (a < b ? -1 : 1))),
  networks: [...index(ipv4), ...index(ipv6)],
  asns: index(asn),
  servers,
};
// A truncated download must not quietly shrink the list.
if (Object.keys(result.domains).length < 1_000 || result.networks.length < 200 || result.asns.length < 100) {
  throw new Error("The lists look too small. Nothing was changed.");
}
writeFileSync(path.join(import.meta.dirname, "../src/worker/sources/rdap/servers.json"), `${JSON.stringify(result)}\n`);
console.log(`${Object.keys(result.domains).length} domain endings, ${result.networks.length} networks, ${result.asns.length} AS ranges, ${servers.length} servers. Skipped ${skipped} without https.`);

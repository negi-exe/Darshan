import { getDomain } from "tldts";
import type { Indicator } from "../../../shared/indicator";
import type { Finding, SourceAnswer } from "../../../shared/lookup";
import type { JsonAnswer } from "../http";
import { unavailable, type AdapterContext, type SourceAdapter } from "../types";
import { recordSchema, withoutPersonalData, type SafeRecord } from "./record";
import { RDAP_HOSTS, serverForAsn, serverForDomain, serverForIp } from "./servers";

const NAME = "RDAP";

type Answer = JsonAnswer<ReturnType<typeof recordSchema.parse>>;

const ask = (client: AdapterContext["client"], url: string): Promise<Answer> =>
  client.getJson({ url, accept: "application/rdap+json", schema: recordSchema });

export const rdap: SourceAdapter = {
  id: "rdap",
  name: NAME,
  description: "Registration records from the responsible registry, with personal contact details removed.",
  accepts: ["domain", "ip", "asn"],
  hosts: RDAP_HOSTS,
  cacheTtlSeconds: 24 * 60 * 60,
  minIntervalMs: 0,
  // Each registry has its own terms, so this points to our list of them.
  limit: "Each registry sets its own, and few publish a number.",
  termsUrl: "https://github.com/negi-exe/Darshan/blob/main/SOURCES.md",
  linksOpen: true,

  async lookup(input, { client, now }) {
    const retrievedAt = now().toISOString();
    const { answer, notes } = await find(input, client);
    const base = { retrievedAt, sourceUrl: answer.url, warnings: [], notes } satisfies Partial<SourceAnswer>;
    if (!answer.found) return { ...base, status: "empty", findings: [] };
    const record = withoutPersonalData(answer.body);
    const findings: Finding[] = describe(record).map(({ title, value, raw }) => ({ title, value, raw, sourceName: NAME, sourceUrl: answer.url, retrievedAt }));
    return { ...base, status: findings.length > 0 ? "ok" : "empty", findings };
  },
};

async function find({ type, value }: Indicator, client: AdapterContext["client"]): Promise<{ answer: Answer; notes: string[] }> {
  if (type === "ip" || type === "asn") {
    const base = type === "ip" ? serverForIp(value) : serverForAsn(value);
    if (!base) throw unavailable("IANA lists no registry with a secure RDAP service for this.");
    return { answer: await ask(client, type === "ip" ? `${base}ip/${value}` : `${base}autnum/${value.slice(2)}`), notes: [] };
  }

  const server = serverForDomain(value);
  if (!server) throw unavailable(`The registry for .${value.split(".").at(-1) ?? ""} has no secure RDAP service listed by IANA.`);
  // Registries know example.com, not www.example.com. The Public Suffix List says where the
  // registered name starts. Guessing from the answers fails: Nominet has a record for co.uk itself.
  const name = getDomain(value, { validateHostname: false }) ?? value;
  const answer = await ask(client, `${server}domain/${name}`);
  if (!answer.found) return { answer, notes: ["The registry has no record of this name. It may not be registered."] };
  return { answer, notes: name === value ? [] : [`This is the registration of ${name}. Names under it are not registered separately.`] };
}

interface Item {
  title: string;
  value: string;
  raw: unknown;
}

const EVENTS: Readonly<Record<string, string>> = {
  registration: "Registered",
  expiration: "Expires",
  "last changed": "Last changed",
  transfer: "Transferred",
  reregistration: "Registered again",
};

function describe(record: SafeRecord): Item[] {
  const items: Item[] = [];
  const add = (title: string, value: string | undefined, raw: unknown) => {
    if (value) items.push({ title, value, raw });
  };
  const { registrar, startAddress, endAddress, startAutnum, endAutnum } = record;

  add("Domain", record.ldhName?.toLowerCase(), { ldhName: record.ldhName, unicodeName: record.unicodeName, handle: record.handle });
  if (startAddress && endAddress) add("Address range", `${startAddress} – ${endAddress}`, { startAddress, endAddress, handle: record.handle, parentHandle: record.parentHandle });
  if (startAutnum !== undefined) {
    const last = endAutnum ?? startAutnum;
    add("AS number", last === startAutnum ? `AS${startAutnum}` : `AS${startAutnum} – AS${last}`, { startAutnum, endAutnum, handle: record.handle });
  }
  add("Name", record.name, { name: record.name });
  add("Organization", record.organization, { organization: record.organization });
  add("Country", record.country, { country: record.country });
  add("Allocation type", record.type ?? undefined, { type: record.type });
  if (registrar) add("Registrar", [registrar.name, registrar.ianaId ? `(IANA ${registrar.ianaId})` : ""].filter(Boolean).join(" "), { registrar });
  for (const event of record.events ?? []) {
    const title = EVENTS[event.eventAction?.toLowerCase() ?? ""];
    if (title) add(title, event.eventDate, event);
  }
  for (const status of record.status ?? []) add("Status", status, { status });
  for (const nameserver of record.nameservers ?? []) add("Name server", nameserver.ldhName?.toLowerCase().replace(/\.$/, ""), nameserver);
  if (record.secureDNS?.delegationSigned !== undefined) add("DNSSEC", record.secureDNS.delegationSigned ? "Signed" : "Not signed", record.secureDNS);
  return items;
}

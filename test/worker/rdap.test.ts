import { describe, expect, it, vi } from "vitest";
import type { Indicator } from "../../src/shared/indicator";
import type { JsonAnswer, JsonRequest, SourceClient } from "../../src/worker/sources/http";
import { rdap } from "../../src/worker/sources/rdap";
import { recordSchema, withoutPersonalData } from "../../src/worker/sources/rdap/record";
import captured from "./fixtures/rdap.json";
import { RDAP_HOSTS, serverForAsn, serverForDomain, serverForIp } from "../../src/worker/sources/rdap/servers";

const lookup = (indicator: Indicator, answers: Record<string, unknown>) => {
  const asked: string[] = [];
  const getJson = vi.fn(<T>({ url, schema }: JsonRequest<T>): Promise<JsonAnswer<T>> => {
    asked.push(url);
    return Promise.resolve(url in answers ? { found: true, body: schema.parse(answers[url]), url } : { found: false, url });
  });
  const client = { getJson } as unknown as SourceClient;
  return { asked, result: rdap.lookup(indicator, { client, now: () => new Date("2026-01-01T00:00:00Z") }) };
};
const domain = (value: string): Indicator => ({ type: "domain", value });
const VERISIGN = "https://rdap.verisign.com/com/v1/domain/";

const card = (kind: string, name: string) => [
  "vcard",
  [
    ["version", {}, "text", "4.0"],
    ["fn", {}, "text", name],
    ["kind", {}, "text", kind],
    ["org", {}, "text", "PRIVATE-ORG"],
    ["email", {}, "text", "PRIVATE-EMAIL@example.com"],
    ["tel", { type: "voice" }, "uri", "tel:+1.PRIVATE-PHONE"],
    ["adr", {}, "text", ["", "", "PRIVATE-STREET", "PRIVATE-CITY", "", "", ""]],
  ],
];
const contacts = (kind = "individual") => [
  { objectClassName: "entity", handle: "PRIVATE-HANDLE", roles: ["registrant"], vcardArray: card(kind, "PRIVATE-REGISTRANT"), remarks: [{ description: ["PRIVATE-REMARK"] }] },
  { objectClassName: "entity", roles: ["administrative", "technical", "abuse"], vcardArray: card("individual", "PRIVATE-CONTACT") },
  {
    objectClassName: "entity",
    roles: ["registrar"],
    publicIds: [{ type: "IANA Registrar ID", identifier: "292" }],
    vcardArray: ["vcard", [["version", {}, "text", "4.0"], ["fn", {}, "text", "Example Registrar"], ["email", {}, "text", "PRIVATE-EMAIL"]]],
    entities: [{ roles: ["abuse"], vcardArray: card("individual", "PRIVATE-ABUSE") }],
  },
];
const record = (over: object = {}) => ({
  objectClassName: "domain",
  ldhName: "EXAMPLE.COM",
  handle: "123_DOMAIN",
  status: ["client transfer prohibited"],
  events: [{ eventAction: "registration", eventDate: "1995-08-14T04:00:00Z", eventActor: "PRIVATE-ACTOR" }, { eventAction: "expiration" }, { eventAction: "last update of RDAP database", eventDate: "2026-01-01T00:00:00Z" }],
  nameservers: [{ objectClassName: "nameserver", ldhName: "NS1.EXAMPLE.NET", entities: contacts() }],
  secureDNS: { delegationSigned: true },
  entities: contacts(),
  remarks: [{ title: "PRIVATE", description: ["PRIVATE-REMARK"] }],
  notices: [{ description: ["PRIVATE-NOTICE"] }],
  port43: "whois.example",
  ...over,
});

describe("personal data", () => {
  it.each(["individual", "org"])("never leaves a domain record, even when the registrant is marked %s", async (kind) => {
    const { result } = lookup(domain("example.com"), { [`${VERISIGN}example.com`]: record({ entities: contacts(kind) }) });
    const answer = await result;
    expect(JSON.stringify(answer)).not.toContain("PRIVATE");
    expect(answer).toMatchObject({ status: "ok" });
  });

  it("leaves a network record only as the name of an organization", () => {
    const network = (kind: string) => withoutPersonalData(recordSchema.parse(record({ objectClassName: "ip network", entities: contacts(kind) })));
    expect(network("org").organization).toBe("PRIVATE-REGISTRANT");
    expect(JSON.stringify(network("org")).replace("PRIVATE-REGISTRANT", "")).not.toContain("PRIVATE");
    for (const kind of ["individual", "group", "", "ORG"]) expect(JSON.stringify(network(kind))).not.toContain("PRIVATE");
  });

  it("keeps nothing it does not recognise", () => {
    const safe = withoutPersonalData(recordSchema.parse(record({ registrantName: "PRIVATE", contacts: ["PRIVATE"], lang: "PRIVATE" })));
    expect(Object.keys(safe).sort()).toEqual(["events", "handle", "ldhName", "nameservers", "objectClassName", "registrar", "secureDNS", "status"]);
  });
});

describe("real answers", () => {
  // Contact values in the captured file are replaced by "PRIVATE", so any leak is visible.
  it.each([
    ["domain", "github.com", { Domain: "github.com", DNSSEC: "Not signed" }],
    ["domain", "wikipedia.org", { Domain: "wikipedia.org" }],
    ["domain", "bbc.co.uk", { Domain: "bbc.co.uk" }],
    ["ip", "8.8.8.8", { "Address range": "8.8.8.0 – 8.8.8.255", Organization: "Google LLC", "Allocation type": "DIRECT ALLOCATION" }],
    ["ip", "193.0.6.139", { "Address range": "193.0.0.0 – 193.0.7.255", Country: "NL" }],
    ["asn", "AS13335", { "AS number": "AS13335", Name: "CLOUDFLARENET", Organization: "Cloudflare, Inc." }],
    ["asn", "AS3333", { "AS number": "AS3333", Name: "RIPE-NCC-AS" }],
  ] as const)("reads %s %s", async (type, value, expected) => {
    const { url, body } = captured[value];
    const answer = await lookup({ type, value }, { [url]: body }).result;
    if (answer.status !== "ok") throw new Error(answer.status);
    expect(Object.fromEntries(answer.findings.map((finding) => [finding.title, finding.value]))).toMatchObject(expected);
    if (type === "domain") expect(answer.findings.map(({ title }) => title)).toEqual(expect.arrayContaining(["Registrar", "Registered", "Expires", "Name server", "Status"]));
    expect(answer.findings.filter(({ title, value }) => title === "Name server" && value.endsWith("."))).toEqual([]);
    expect(JSON.stringify(answer)).not.toContain("PRIVATE");
  });
});

describe("RDAP domains", () => {
  it("describes the registration", async () => {
    const answer = await lookup(domain("example.com"), { [`${VERISIGN}example.com`]: record() }).result;
    if (answer.status !== "ok") throw new Error(answer.status);
    expect(answer.findings.map(({ title, value }) => [title, value])).toEqual([
      ["Domain", "example.com"],
      ["Registrar", "Example Registrar (IANA 292)"],
      ["Registered", "1995-08-14T04:00:00Z"],
      ["Status", "client transfer prohibited"],
      ["Name server", "ns1.example.net"],
      ["DNSSEC", "Signed"],
    ]);
    expect(answer.findings[0]).toMatchObject({ sourceName: "RDAP", sourceUrl: `${VERISIGN}example.com`, retrievedAt: "2026-01-01T00:00:00.000Z" });
    expect(answer.notes).toEqual([]);
  });

  it("asks for the registered name, and says so", async () => {
    const { asked, result } = lookup(domain("a.b.c.example.com"), { [`${VERISIGN}example.com`]: record() });
    expect(await result).toMatchObject({ status: "ok", notes: [expect.stringContaining("registration of example.com")] });
    expect(asked).toEqual([`${VERISIGN}example.com`]);
  });

  it.each([
    ["www.bbc.co.uk", "https://rdap.nominet.uk/uk/domain/bbc.co.uk"],
    ["bbc.co.uk", "https://rdap.nominet.uk/uk/domain/bbc.co.uk"],
    ["_dmarc.example.com", `${VERISIGN}example.com`],
  ])("asks once about %s, never about a public ending", async (name, url) => {
    const { asked, result } = lookup(domain(name), {});
    expect(await result).toMatchObject({ status: "empty", findings: [], sourceUrl: url, notes: [expect.stringContaining("no record")] });
    expect(asked).toEqual([url]);
  });

  it("is unavailable, not empty, when a registry has no RDAP service", async () => {
    const { asked, result } = lookup(domain("github.io"), {});
    await expect(result).rejects.toMatchObject({ failure: { status: "unavailable", message: expect.stringContaining(".io") as string } });
    expect(asked).toEqual([]);
  });
});

describe("RDAP networks", () => {
  it("describes an address range and an AS number", async () => {
    const ip = await lookup({ type: "ip", value: "8.8.8.8" }, {
      "https://rdap.arin.net/registry/ip/8.8.8.8": { objectClassName: "ip network", startAddress: "8.8.8.0", endAddress: "8.8.8.255", name: "GOGL", entities: contacts("org") },
    }).result;
    expect(ip).toMatchObject({ status: "ok", findings: [{ title: "Address range", value: "8.8.8.0 – 8.8.8.255" }, { title: "Name", value: "GOGL" }, { title: "Organization" }, { title: "Registrar" }] });
    const asn = await lookup({ type: "asn", value: "AS13335" }, {
      "https://rdap.arin.net/registry/autnum/13335": { objectClassName: "autnum", startAutnum: 13335, endAutnum: 13335, name: "CLOUDFLARENET" },
    }).result;
    expect(asn).toMatchObject({ status: "ok", findings: [{ title: "AS number", value: "AS13335" }, { title: "Name", value: "CLOUDFLARENET" }] });
  });
});

describe("registry list", () => {
  it("finds the registry for a domain", () => {
    expect(serverForDomain("www.example.com")).toBe("https://rdap.verisign.com/com/v1/");
    expect(serverForDomain("example.co.uk")).toBe("https://rdap.nominet.uk/uk/");
    for (const name of ["example.io", "example.constructor", "example.__proto__", "com"]) expect(serverForDomain(name)).toBeNull();
  });

  it("finds the registry for an address or AS number", () => {
    expect(serverForIp("8.8.8.8")).toContain("arin");
    expect(serverForIp("193.0.6.139")).toContain("ripe");
    expect(serverForIp("1.1.1.1")).toContain("apnic");
    expect(serverForIp("2606:4700:4700::1111")).toContain("arin");
    expect(serverForIp("2001:4200::1")).toContain("afrinic");
    expect(serverForAsn("AS3333")).toContain("ripe");
    expect(serverForAsn("AS13335")).toContain("arin");
    expect(serverForAsn("AS4199999999")).toBeNull();
  });

  it("holds only plain hostnames", () => {
    expect(RDAP_HOSTS.size).toBeGreaterThan(300);
    for (const host of RDAP_HOSTS) expect(host).toMatch(/^[a-z0-9.-]+\.[a-z0-9-]*[a-z][a-z0-9-]*$/);
  });
});

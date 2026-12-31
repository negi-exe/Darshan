import { describe, expect, it, vi } from "vitest";
import type { Indicator } from "../../src/shared/indicator";
import type { SourceAnswer } from "../../src/shared/lookup";
import { namesUnder } from "../../src/worker/sources/certificates";
import { certspotter } from "../../src/worker/sources/certspotter";
import { crtsh } from "../../src/worker/sources/crtsh";
import { createClient } from "../../src/worker/sources/http";
import { internetdb } from "../../src/worker/sources/internetdb";
import { SOURCES } from "../../src/worker/sources/registry";
import { ripestat } from "../../src/worker/sources/ripestat";
import { SourceError, type SourceAdapter } from "../../src/worker/sources/types";
import { wayback } from "../../src/worker/sources/wayback";
import captured from "./fixtures/infrastructure.json";

const limits = { blockedUntil: () => Promise.resolve(null), block: () => Promise.resolve() };
type Reply = (url: URL) => Response | Promise<Response>;

/** The real client with a stand-in for the internet, so hosts, limits and formats are tested too. */
async function look(adapter: SourceAdapter, input: Indicator, reply: Reply) {
  const urls: URL[] = [];
  vi.stubGlobal("fetch", vi.fn((url: URL) => { urls.push(url); return Promise.resolve(reply(url)); }));
  const client = createClient(adapter.hosts, limits, { sleep: () => Promise.resolve(), timeoutMs: adapter.timeoutMs });
  const result = await adapter.lookup(input, { client, now: () => new Date("2026-12-31T00:00:00Z") });
  if (!("findings" in result)) throw new Error(result.status);
  return Object.assign(result, { urls });
}
const failure = async (work: Promise<unknown>) => {
  const error: unknown = await work.catch((reason: unknown) => reason);
  if (!(error instanceof SourceError)) throw new Error("It did not fail as a source should.");
  return error.failure;
};
const values = ({ findings }: SourceAnswer, title: string) => findings.filter((finding) => finding.title.startsWith(title)).map(({ value }) => value);
const json = (body: unknown, init?: ResponseInit): Reply => () => Response.json(body, init);
const domain = (value: string): Indicator => ({ type: "domain", value });
const ip = (value: string): Indicator => ({ type: "ip", value });
const call = (url: URL) => url.pathname.split("/")[2] ?? "";
const ripe = (over: Record<string, Reply> = {}): Reply => (url) => over[call(url)]?.(url) ?? Response.json((captured.ripestat as Record<string, unknown>)[call(url)]);

describe("every infrastructure source", () => {
  const cases: [SourceAdapter, Indicator, unknown][] = [
    [crtsh, domain("debian.org"), captured.crtsh], [certspotter, domain("debian.org"), captured.certspotter], [internetdb, ip("45.33.32.156"), captured.internetdb],
    [ripestat, ip("193.0.6.139"), {}], [wayback, domain("archive.org"), captured.wayback],
  ];
  it.each(cases)("$id fails as a failure, never as nothing found", async (adapter, input) => {
    expect(await failure(look(adapter, input, () => new Response("slow down", { status: 429, headers: { "retry-after": "60" } })))).toMatchObject({ status: "rate_limited" });
    expect(await failure(look(adapter, input, () => new Response("down", { status: 502 })))).toMatchObject({ status: "unavailable" });
    expect(await failure(look(adapter, input, () => new Response("<html>")))).toMatchObject({ status: "unavailable", message: expect.stringContaining("not valid JSON") as string });
    expect(await failure(look(adapter, input, json({ surprise: true })))).toMatchObject({ status: "unavailable", message: expect.stringContaining("unexpected format") as string });
    expect(await failure(look(adapter, input, () => Promise.reject(new DOMException("", "TimeoutError"))))).toMatchObject({ status: "unavailable", message: `No answer within ${(adapter.timeoutMs ?? 8_000) / 1_000} seconds.` });
  });

  it("can stand in only for a source that takes the same searches", () => {
    for (const { fallbackFor, accepts } of SOURCES.filter((source) => source.fallbackFor)) expect(SOURCES.find(({ id }) => id === fallbackFor)?.accepts).toEqual(accepts);
  });
});

describe("certificates", () => {
  it("reads crt.sh: names first, then the newest certificates, each with its own address", async () => {
    const answer = await look(crtsh, domain("debian.org"), json(captured.crtsh));
    expect(answer.urls.map(String)).toEqual(["https://crt.sh/?q=debian.org&exclude=expired&deduplicate=Y&output=json"]);
    expect(answer.sourceUrl).not.toContain("json");
    expect(values(answer, "Name")).toContain("l10n.debian.org");
    expect(new Set(values(answer, "Name")).size).toBe(values(answer, "Name").length);
    expect(values(answer, "Certificate")[0]).toMatch(/^\S+debian\.org.*, valid \d{4}-\d\d-\d\d to \d{4}-\d\d-\d\d, from Let's Encrypt$/);
    expect(answer.findings.at(-1)).toMatchObject({ sourceName: "crt.sh", sourceUrl: expect.stringMatching(/^https:\/\/crt\.sh\/\?id=\d+$/) as string, raw: { serialNumber: expect.any(String) as string } });
  });

  it("reads Cert Spotter the same way", async () => {
    const answer = await look(certspotter, domain("debian.org"), json(captured.certspotter));
    expect(answer.urls[0]?.searchParams.getAll("expand")).toEqual(["dns_names", "issuer"]);
    expect(values(answer, "Name")).toContain("micronews.debian.org");
    expect(values(answer, "Certificate")).toHaveLength(3);
    const outage = await failure(look(certspotter, domain("debian.org"), json({ code: "service_outage", message: "Unavailable" }, { status: 503 })));
    expect(outage.status).toBe("unavailable");
  });

  it("drops people, email addresses and names outside the domain before anything is kept", async () => {
    expect(namesUnder("example.com", ["Jane Doe", "jane@example.com", "*.Example.com", "a.example.com", "notexample.com", "example.com", "example.com.evil.org"])).toEqual(["*.example.com", "a.example.com", "example.com"]);
    const row = { id: 1, issuer_name: "C=US, O=\"Test, Inc\"", common_name: "Jane Doe", name_value: "jane@example.com", not_before: "2026-01-01T00:00:00", not_after: "2027-01-01T00:00:00", serial_number: "01" };
    const answer = await look(crtsh, domain("example.com"), json([row, { ...row, id: 2, name_value: "jane@example.com\nmail.example.com" }]));
    expect(JSON.stringify(answer.findings)).not.toMatch(/jane/i);
    expect(values(answer, "Name")).toEqual(["mail.example.com"]);
  });

  it("limits long lists, keeps the newest and says so", async () => {
    const rows = Array.from({ length: 300 }, (_, index) => ({ id: index, issuer_name: "O=Test", common_name: null, name_value: `h${index}.example.com`, not_before: new Date(Date.UTC(2026, 0, 1) + index * 3_600_000).toISOString(), not_after: "2027-01-01", serial_number: "1" }));
    const answer = await look(crtsh, domain("example.com"), json(rows));
    expect([values(answer, "Name").length, values(answer, "Certificate").length]).toEqual([200, 50]);
    expect(values(answer, "Certificate")[0]).toContain("h299.example.com");
    expect(answer.notes.join(" ")).toMatch(/300 names were found.*300 certificates were found/);
  });

  it("is empty when there are none", async () => {
    expect(await look(crtsh, domain("example.com"), json([]))).toMatchObject({ status: "empty", findings: [] });
  });
});

describe("Shodan InternetDB", () => {
  it("labels everything as last observed", async () => {
    const answer = await look(internetdb, ip("45.33.32.156"), json(captured.internetdb));
    expect(answer.findings.every(({ title }) => title.endsWith(", last observed"))).toBe(true);
    expect(values(answer, "Open ports")).toEqual(["22, 80, 123, 31337"]);
    expect(values(answer, "Possible vulnerability")).toEqual(["CVE-2022-29404", "CVE-2021-26691", "CVE-2017-9788", "CVE-2016-5387", "CVE-2009-2299"]);
    expect(answer.notes.join(" ")).toContain("does not prove");
  });

  it("takes a 404 as nothing known", async () => {
    expect(await look(internetdb, ip("192.0.2.1"), json(captured.internetdbNone, { status: 404 }))).toMatchObject({ status: "empty" });
  });
});

describe("RIPEstat", () => {
  it("finds an address's range, network and reverse DNS", async () => {
    const answer = await look(ripestat, ip("193.0.6.139"), ripe());
    expect(answer.findings.map(({ title, value }) => [title, value])).toEqual([["Announced range", "193.0.0.0/21"], ["Announced by", "AS3333, RIPE-NCC-AS"], ["Reverse DNS", "www.ripe.net"]]);
    expect(answer.urls.every(({ searchParams }) => searchParams.get("sourceapp") === "osint-workbench")).toBe(true);
  });

  it("keeps a network's short name and not who registered it, which can be a person", async () => {
    const holder = json({ status: "ok", data: { holder: "DOE-AS Jane Doe", announced: true } });
    for (const input of [ip("193.0.6.139"), { type: "asn", value: "AS3333" } as const]) {
      const answer = await look(ripestat, input, ripe({ "as-overview": holder }));
      expect(JSON.stringify(answer)).toContain("DOE-AS");
      expect(JSON.stringify(answer)).not.toContain("Jane");
    }
  });

  it("describes a network, busiest neighbours first", async () => {
    const answer = await look(ripestat, { type: "asn", value: "AS3333" }, ripe());
    expect(values(answer, "Network name")).toEqual(["RIPE-NCC-AS"]);
    expect(values(answer, "Announced range")).toContain("193.0.12.0/23");
    expect(values(answer, "Neighbour before it")).toHaveLength(15);
    expect(values(answer, "Neighbour before it")[0]).toMatch(/^AS\d+$/);
    expect(values(answer, "Neighbour after it")).toHaveLength(2);
    expect(answer.notes.join(" ")).toContain("18 were seen");
  });

  it("says which part is missing, and that an address nobody announces is just that", async () => {
    const partial = await look(ripestat, { type: "asn", value: "AS3333" }, ripe({ "asn-neighbours": () => new Response("", { status: 500 }) }));
    expect(partial.warnings).toEqual([expect.stringContaining("Neighbours could not be fetched")]);
    const none = await look(ripestat, ip("6.6.6.6"), ripe({ "network-info": json(captured.ripestat["network-info none"]), "reverse-dns-ip": json({ status: "ok", data: { result: null } }) }));
    expect(none).toMatchObject({ status: "empty", warnings: [], notes: ["No network announces this address now."] });
  });
});

describe("Wayback Machine", () => {
  const newest = [captured.wayback[0], ["20261230120000", "https://archive.org/", "text/html", "200", "AAAA"]];
  const reply: Reply = (url) => Response.json(url.searchParams.get("limit") === "-1" ? newest : captured.wayback);

  it("lists the newest copy, then one a year, linking only to the Archive", async () => {
    const answer = await look(wayback, { type: "url", value: "https://archive.org/?a=1&b=2" }, reply);
    expect(answer.urls.map(({ searchParams }) => [searchParams.get("url"), searchParams.get("limit")])).toEqual([["https://archive.org/?a=1&b=2", "40"], ["https://archive.org/?a=1&b=2", "-1"]]);
    expect(answer.findings.map(({ title, value }) => `${title}: ${value}`)).toEqual([
      "Newest copy, 2026-12-30: https://archive.org/, status 200", "Copy, 2002-01-20: http://www.archive.org:80/", "Copy, 1998-01-09: http://archive.org:80/, status 200", "First copy, 1997-01-26: http://www.archive.org:80/, status 200",
    ]);
    expect(answer.findings.every(({ sourceUrl }) => sourceUrl.startsWith("https://web.archive.org/web/"))).toBe(true);
  });

  it("keeps the yearly list when the newest copy fails, and asks nothing more when there is none", async () => {
    const partial = await look(wayback, domain("archive.org"), (url) => (url.searchParams.get("limit") === "-1" ? new Response("", { status: 429 }) : Response.json(captured.wayback)));
    expect([partial.findings.length, partial.warnings.length]).toEqual([3, 1]);
    const none = await look(wayback, domain("example.com"), json([]));
    expect([none.status, none.urls.length]).toEqual(["empty", 1]);
  });
});

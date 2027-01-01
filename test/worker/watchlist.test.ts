import { createExecutionContext, waitOnExecutionContext } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { watchlistSchema, type Watchlist } from "../../src/shared/watchlist";
import worker from "../../src/worker/index";
import { checkWatchlist } from "../../src/worker/jobs/check-watchlist";
import { call, callAsOwner, configured, ORIGIN } from "./helpers";

const START = Date.parse("2027-01-01T00:01:00.000Z");
const day = (days: number) => new Date(START + days * 86_400_000);
const CODES: Record<string, number> = { A: 1, AAAA: 28, MX: 15, NS: 2, TXT: 16, CAA: 257 };
let records: Record<string, string[] | "fail">;
let issued: { id: string; names: string[] }[];
let exploited: { cveID: string; [field: string]: unknown }[];
let kev: () => Response;
let asked: string[];
let logged: string[];

beforeEach(async () => {
  await env.DB.batch(["watchlist_items", "watchlist_links", "source_health", "source_usage", "source_limits", "user_rate_limits", "sessions"].map((table) => env.DB.prepare(`DELETE FROM ${table}`)));
  records = { A: ["192.0.2.1"], MX: ["10 Mail.example.org."], NS: ["ns1.example.org."] };
  issued = [];
  exploited = [{ cveID: "CVE-2020-0001", vulnerabilityName: "Other" }];
  kev = () => new Response(JSON.stringify({ title: "Catalog", count: exploited.length, vulnerabilities: exploited }, null, 2));
  asked = [];
  logged = [];
  for (const level of ["log", "warn", "error"] as const) vi.spyOn(console, level).mockImplementation((line: unknown) => { logged.push(String(line)); });
  vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
    const url = new URL(input instanceof Request ? input.url : input);
    asked.push(url.href);
    if (url.hostname === "cloudflare-dns.com") {
      const type = url.searchParams.get("type") ?? "";
      const found = records[type];
      if (found === "fail") return Promise.resolve(Response.json({ Status: 2 }));
      return Promise.resolve(Response.json({ Status: 0, Answer: (found ?? []).map((data) => ({ name: "debian.org", type: CODES[type], TTL: Math.floor(Math.random() * 300), data })) }));
    }
    if (url.hostname === "api.certspotter.com") {
      const from = issued.findIndex(({ id }) => id === url.searchParams.get("after")) + 1;
      return Promise.resolve(Response.json(issued.slice(from, from + 2).map(({ id, names }) => ({ id, cert_sha256: null, dns_names: names, issuer: { friendly_name: "Test CA", name: "O=Test CA" }, not_before: "2027-01-01T00:00:00Z", not_after: "2027-03-01T00:00:00Z", revoked: false }))));
    }
    if (url.hostname === "www.cisa.gov") return Promise.resolve(kev());
    return Promise.reject(new Error("unexpected outbound request"));
  });
});
afterEach(() => { vi.restoreAllMocks(); });

const post = (body?: unknown) => ({ method: "POST", headers: { "content-type": "application/json", origin: ORIGIN, "sec-fetch-site": "same-origin" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
const send = async (path: string, body?: unknown, status = 200) => {
  const response = await callAsOwner(path, post(body));
  expect(response.status, path).toBe(status);
  return response;
};
const read = async () => watchlistSchema.parse(await (await callAsOwner("/api/watchlist")).json());
const add = async (type: string, value: string) => (await send("/api/watchlist/items", { indicator: { type, value } })).json<Watchlist>();
/** New items are due at once by the real clock, so the tests move them to theirs. */
const due = () => env.DB.prepare("UPDATE watchlist_checks SET next_at = ?").bind(new Date(START).toISOString()).run();
/** Runs the timer until nothing is due. */
const run = async (now: Date) => {
  const made: string[] = [];
  for (let check = await checkWatchlist(env.DB, now); check && made.length < 30; check = await checkWatchlist(env.DB, now)) made.push(`${check.kind} ${check.status}`);
  return made;
};
const checkOf = (list: Watchlist, kind: string) => list.items[0]?.checks.find((check) => check.kind === kind);
const watchDomain = async () => { await add("domain", "debian.org"); await due(); };

describe("the list", () => {
  it("needs the owner", async () => {
    for (const [path, init] of [["/api/watchlist"], ["/api/watchlist/items", post({})], ["/api/watchlist/seen", post()], ["/api/watchlist/links", post({})]] as const) expect((await call(path, init)).status, path).toBe(401);
  });

  it("adds a domain once, and asks nobody yet", async () => {
    await add("domain", "debian.org");
    const { items } = await add("domain", "debian.org");
    expect(items).toMatchObject([{ indicator: { type: "domain", value: "debian.org" }, checks: [{ kind: "certificates", facts: null, problem: null }, { kind: "dns", facts: null }] }]);
    expect(asked).toEqual([]);
  });

  it.each([["an address", "ip", "9.9.9.9"], ["another form", "domain", "Debian.org"], ["the wrong kind", "cve", "debian.org"], ["a private name", "domain", "printer.local"]])("refuses %s", async (_name, type, value) => {
    await send("/api/watchlist/items", { indicator: { type, value } }, 400);
  });

  it("stops at 25, and makes room when one is removed", async () => {
    for (let n = 0; n < 25; n++) await add("domain", `host${n}.debian.org`);
    expect(await (await send("/api/watchlist/items", { indicator: { type: "domain", value: "debian.org" } }, 409)).text()).toContain("already watch 25");
    const first = (await read()).items[0];
    await send(`/api/watchlist/items/${first?.id ?? ""}/delete`);
    expect((await add("domain", "debian.org")).items).toHaveLength(25);
  });

  it("keeps pages, each once, and only of this site", async () => {
    await send("/api/watchlist/links", { links: [{ title: "Japan", to: "/country/JP" }, { title: "Japan", to: "/country/JP" }] });
    const japan = [{ title: "Japan", to: "/country/JP" }];
    expect(await (await send("/api/watchlist/links", { links: [...japan, { title: "BTC", to: "/chart/BTC" }] })).json<Watchlist>()).toMatchObject({ links: [...japan, { to: "/chart/BTC" }].sort((a, b) => (a.to === "/country/JP" ? 0 : 1) - (b.to === "/country/JP" ? 0 : 1)) });
    for (const to of ["https://evil.example", "//evil.example", ""]) await send("/api/watchlist/links", { links: [{ title: "x", to }] }, 400);
    await send("/api/watchlist/links", { links: Array.from({ length: 59 }, (_, n) => ({ title: "x", to: `/weather#${n}` })) }, 409);
    await send("/api/watchlist/links/delete", { to: "/country/JP" });
    expect((await read()).links).toEqual([{ title: "BTC", to: "/chart/BTC" }]);
  });

  it("does not touch another owner's things", async () => {
    await env.DB.prepare("INSERT INTO watchlist_items VALUES ('other', 2002, 'domain', 'debian.org', 'a')").run();
    await env.DB.prepare("INSERT INTO watchlist_checks (item_id, check_kind, next_at) VALUES ('other', 'dns', 'a')").run();
    await send("/api/watchlist/items/other/check/dns", undefined, 404);
    await send("/api/watchlist/items/other/delete", undefined, 404);
    expect(await read()).toEqual({ items: [], links: [], changes: [], unseen: 0 });
    expect(asked).toEqual([]);
  });
});

describe("DNS", () => {
  it("records a first answer, then only what changed", async () => {
    await watchDomain();
    expect(await run(day(0))).toEqual(["certificates ok", "dns ok"]);
    expect(checkOf(await read(), "dns")).toMatchObject({ problem: null, facts: { A: ["192.0.2.1"], MX: ["10 mail.example.org."], TXT: [] }, retrievedAt: day(0).toISOString() });
    expect(await run(day(0.9))).toEqual([]);
    expect(await run(day(1))).toEqual(["certificates ok", "dns ok"]);
    expect((await read()).changes).toEqual([]);

    records = { ...records, MX: ["10 mail.evil.example."], TXT: ["\"v=spf1 -all\""] };
    expect(await run(day(2))).toContain("dns changed");
    const { changes, unseen } = await read();
    expect(unseen).toBe(1);
    expect(changes).toMatchObject([{
      kind: "dns", before: { MX: ["10 mail.example.org."], TXT: [] }, after: { MX: ["10 mail.evil.example."], TXT: ["\"v=spf1 -all\""] }, beforeAt: day(1).toISOString(), detectedAt: day(2).toISOString(), seen: false,
      sourceUrl: "https://cloudflare-dns.com/dns-query?name=debian.org&type=A", raw: { MX: { status: 0, records: [{ data: "10 mail.evil.example." }] } },
    }]);
    expect(Object.keys(changes[0]?.after ?? {})).toEqual(["MX", "TXT"]);
    expect(await (await send("/api/watchlist/seen")).json()).toMatchObject({ unseen: 0, changes: [{ seen: true }] });
  });

  it("never takes a failure for a change", async () => {
    await watchDomain();
    await run(day(0));
    records = { A: "fail", AAAA: "fail", MX: "fail", NS: "fail", TXT: "fail", CAA: "fail" };
    expect(await run(day(1))).toContain("dns unavailable");
    let list = await read();
    expect(list.changes).toEqual([]);
    expect(checkOf(list, "dns")).toMatchObject({ problem: "DNS error SERVFAIL.", facts: { A: ["192.0.2.1"] }, retrievedAt: day(0).toISOString() });
    // Tried again after an hour. One type still fails, so it keeps its last answer.
    records = { A: ["192.0.2.1"], MX: "fail", NS: ["ns2.example.org."] };
    expect(await run(day(1 + 1 / 24))).toEqual(["dns changed"]);
    list = await read();
    expect(list.changes).toMatchObject([{ before: { NS: ["ns1.example.org."] }, after: { NS: ["ns2.example.org."] } }]);
    expect(Object.keys(list.changes[0]?.after ?? {})).toEqual(["NS"]);
    expect(checkOf(list, "dns")).toMatchObject({ problem: "MX records could not be read. DNS error SERVFAIL.", facts: { MX: ["10 mail.example.org."], NS: ["ns2.example.org."] } });
  });

  it("does not report a first answer that came late as a change", async () => {
    records.CAA = "fail";
    await watchDomain();
    await run(day(0));
    records.CAA = ["0 issue \"ca.example\""];
    await run(day(1));
    expect((await read()).changes).toEqual([]);
  });

  it("learns the addresses of a network that takes turns, and still reports a new one", async () => {
    await watchDomain();
    await run(day(0));
    records.A = ["192.0.2.2"];
    expect(await run(day(1))).toContain("dns changed");
    records.A = ["192.0.2.1"];
    expect(await run(day(2))).toContain("dns ok");
    records.A = ["192.0.2.1", "192.0.2.9"];
    expect(await run(day(3))).toContain("dns changed");
    records.A = [];
    expect(await run(day(4))).toContain("dns changed");
  });
});

describe("certificates", () => {
  it("reads what exists first, then reports new ones and names not seen before", async () => {
    issued = ["a", "b", "c"].map((id) => ({ id, names: [`${id}.debian.org`, "person@debian.org", "other.example"] }));
    await watchDomain();
    // Two a page, then one, then the empty answer that ends the list.
    expect((await run(day(0))).filter((line) => line.startsWith("cert"))).toEqual(["certificates ok", "certificates ok", "certificates ok"]);
    let list = await read();
    expect(list.changes).toEqual([]);
    expect(checkOf(list, "certificates")).toMatchObject({ reading: false, facts: { "Latest certificates": ["c.debian.org, valid 2027-01-01 to 2027-03-01, from Test CA", /^b/, /^a/].map((text) => (typeof text === "string" ? text : expect.stringMatching(text) as string)) } });

    issued.push({ id: "d", names: ["a.debian.org", "vpn.debian.org"] });
    expect(await run(day(1))).toContain("certificates changed");
    list = await read();
    expect(list.changes).toMatchObject([{ kind: "certificates", after: { "New certificates": ["a.debian.org and 1 more, valid 2027-01-01 to 2027-03-01, from Test CA"], "Names not seen before": ["vpn.debian.org"] }, raw: [{ id: "d" }] }]);
    expect(JSON.stringify(list)).not.toContain("person");
    expect((await run(day(2))).filter((line) => line.startsWith("cert"))).toEqual(["certificates ok"]);
  });

  it("gives up on a domain with too many, and says so", async () => {
    await watchDomain();
    await env.DB.prepare("UPDATE watchlist_checks SET state_json = ?, source_url = 'https://x.example', retrieved_at = 'a' WHERE check_kind = 'certificates'").bind(JSON.stringify({ facts: {}, reading: true, after: "a", total: 2_000, names: null })).run();
    await run(day(0));
    expect(checkOf(await read(), "certificates")?.problem).toContain("too many to watch");
    expect((await run(day(5))).filter((line) => line.startsWith("cert"))).toEqual([]);
  });
});

describe("exploited vulnerabilities", () => {
  const entry = { cveID: "CVE-2024-3094", vulnerabilityName: "A name with a } in it", dateAdded: "2027-01-01", knownRansomwareCampaignUse: "Unknown", cwes: ["CWE-1"] };
  beforeEach(async () => { await add("cve", "CVE-2024-3094"); await add("cve", "CVE-2020-0001"); await due(); });
  const of = (list: Watchlist) => list.items.find(({ indicator }) => indicator.value === "CVE-2024-3094")?.checks[0];

  it("reads the list once for all, and reports when one is added or its entry changes", async () => {
    expect(await run(day(0))).toEqual(["kev ok"]);
    expect(asked).toHaveLength(1);
    expect(of(await read())).toMatchObject({ facts: { "In CISA’s list": ["No"] }, problem: null });
    exploited.push(entry);
    expect(await run(day(1))).toEqual(["kev changed"]);
    expect((await read()).changes).toMatchObject([{ indicator: { value: "CVE-2024-3094" }, before: { "In CISA’s list": ["No"], Name: [] }, after: { "In CISA’s list": ["Yes"], Name: ["A name with a } in it"] }, raw: entry }]);
    exploited[1] = { ...entry, knownRansomwareCampaignUse: "Known" };
    await run(day(2));
    expect((await read()).changes[0]).toMatchObject({ before: { "Used for ransomware": ["Unknown"] }, after: { "Used for ransomware": ["Known"] } });
  });

  it.each([
    ["an error", () => new Response("down", { status: 503 }), "The source answered with status 503."],
    ["a list cut short", () => new Response('{ "title": "x", "count": 2, "vulnerabilities": [ { "cveID": "CVE-2020-0001" } ] }'), "The list arrived incomplete."],
    ["a web page", () => new Response("<html>"), "The list arrived incomplete."],
  ])("does not take %s for a removal", async (_name, answer, message) => {
    exploited.push(entry);
    await run(day(0));
    kev = answer;
    expect(await run(day(1))).toEqual(["kev unavailable"]);
    const list = await read();
    expect(list.changes).toEqual([]);
    expect(of(list)).toMatchObject({ problem: message, facts: { "In CISA’s list": ["Yes"] }, retrievedAt: day(0).toISOString() });
  });
});

describe("the timer", () => {
  it("makes one check a run, and its log names no target", async () => {
    await watchDomain();
    logged = [];
    const ctx = createExecutionContext();
    await worker.scheduled({ cron: "1-59/5 * * * *", scheduledTime: day(0).getTime(), noRetry: () => undefined }, configured);
    await waitOnExecutionContext(ctx);
    expect(new Set(asked.map((url) => new URL(url).hostname)).size).toBe(1);
    expect(asked.length).toBeLessThanOrEqual(6);
    expect(logged).toEqual([JSON.stringify({ event: "check_watchlist", kind: "certificates", status: "ok" })]);
  });

  it("moves on from a check that was cut off, and says so", async () => {
    await watchDomain();
    vi.mocked(fetch).mockImplementation(() => { throw new RangeError("stand-in for a run stopped halfway"); });
    vi.spyOn(Date, "now").mockImplementationOnce(() => { throw new Error("stopped"); });
    await expect(checkWatchlist(env.DB, day(0))).rejects.toThrow("stopped");
    vi.restoreAllMocks();
    expect(checkOf(await read(), "certificates")).toMatchObject({ problem: "The check was cut off before it finished.", facts: null });
    expect((await env.DB.prepare("SELECT check_kind AS kind FROM watchlist_checks WHERE next_at <= ?").bind(day(0).toISOString()).all()).results).toEqual([{ kind: "dns" }]);
  });

  it("waits as long as a source asks", async () => {
    await watchDomain();
    vi.mocked(fetch).mockImplementation(() => Promise.resolve(new Response("", { status: 429, headers: { "retry-after": "7200" } })));
    await run(day(0));
    const list = await read();
    expect(checkOf(list, "certificates")).toMatchObject({ problem: "The source is limiting requests.", facts: null });
  });

  it("checks on request", async () => {
    const id = (await add("domain", "debian.org")).items[0]?.id ?? "";
    const list = await (await send(`/api/watchlist/items/${id}/check/dns`)).json<Watchlist>();
    expect(checkOf(list, "dns")?.facts).toMatchObject({ A: ["192.0.2.1"] });
    await send(`/api/watchlist/items/${id}/check/ports`, undefined, 404);
  });
});

import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sourceHealthSchema } from "../../src/shared/health";
import type { Indicator } from "../../src/shared/indicator";
import { covers, sourceListSchema, type SourceAnswer } from "../../src/shared/lookup";
import { greynoise } from "../../src/worker/sources/greynoise";
import { createClient } from "../../src/worker/sources/http";
import { EMAIL_REMOVED, withoutEmails } from "../../src/worker/sources/redact";
import { SOURCES } from "../../src/worker/sources/registry";
import { isConfigured, runLookup } from "../../src/worker/sources/run";
import { recordOutcome } from "../../src/worker/sources/store";
import { threatfox } from "../../src/worker/sources/threatfox";
import { SourceError, type SourceAdapter } from "../../src/worker/sources/types";
import { urlhaus } from "../../src/worker/sources/urlhaus";
import { urlscan } from "../../src/worker/sources/urlscan";
import { callAsOwner, configured } from "./helpers";
import captured from "./fixtures/keyed.json";

const KEY = "test-key-0123456789abcdef";
const limits = { blockedUntil: () => Promise.resolve(null), block: vi.fn(() => Promise.resolve()) };
interface Sent { url: URL; method: string; headers: Headers; body: string }
const json = (body: unknown, init?: ResponseInit) => () => Response.json(body, init);

async function look(adapter: SourceAdapter, input: Indicator, reply: () => Response | Promise<Response>, key: string | undefined = KEY) {
  const sent: Sent[] = [];
  vi.stubGlobal("fetch", vi.fn((url: URL, init: { method?: string; headers: Record<string, string>; body?: string }) => {
    sent.push({ url, method: init.method ?? "GET", headers: new Headers(init.headers), body: init.body ?? "" });
    return Promise.resolve(reply());
  }));
  const client = createClient(adapter.hosts, limits, { sleep: () => Promise.resolve(), timeoutMs: adapter.timeoutMs });
  const result = await adapter.lookup(input, { client, key, now: () => new Date("2027-01-01T00:00:00Z") });
  if (!("findings" in result)) throw new Error(result.status);
  return Object.assign(result, { sent });
}
const failure = async (work: Promise<unknown>) => {
  const error: unknown = await work.catch((reason: unknown) => reason);
  if (!(error instanceof SourceError)) throw new Error("It did not fail as a source should.");
  return error.failure;
};
const domain = (value: string): Indicator => ({ type: "domain", value });
const ip = (value: string): Indicator => ({ type: "ip", value });
const SHA256 = "a".repeat(64);
const pairs = ({ findings }: { findings: { title: string; value: string }[] }) => findings.map(({ title, value }) => [title, value]);

afterEach(() => { vi.unstubAllGlobals(); limits.block.mockClear(); });

describe("every source of this phase", () => {
  const cases: [SourceAdapter, Indicator][] = [[urlhaus, domain("vektorex.com")], [threatfox, ip("139.180.203.104")], [urlscan, domain("debian.org")], [greynoise, ip("71.6.135.131")]];
  it.each(cases)("$id fails as a failure, never as nothing found", async (adapter, input) => {
    expect(await failure(look(adapter, input, () => new Response("", { status: 429, headers: { "retry-after": "60" } })))).toMatchObject({ status: "rate_limited" });
    expect(await failure(look(adapter, input, () => new Response("down", { status: 502 })))).toMatchObject({ status: "unavailable" });
    expect(await failure(look(adapter, input, () => new Response("<html>")))).toMatchObject({ message: expect.stringContaining("not valid JSON") as string });
    expect(await failure(look(adapter, input, json({ surprise: true })))).toMatchObject({ message: expect.stringContaining("unexpected format") as string });
    expect(await failure(look(adapter, input, () => Promise.reject(new DOMException("", "TimeoutError"))))).toMatchObject({ status: "unavailable" });
  });

  it("keeps the key in the header, and out of addresses, answers and messages", async () => {
    for (const [adapter, input, header, body] of [[urlhaus, domain("vektorex.com"), "auth-key", captured.urlhausHost], [threatfox, ip("139.180.203.104"), "auth-key", captured.threatfoxIoc], [urlscan, domain("debian.org"), "api-key", captured.urlscan]] as const) {
      const { sent, ...answer } = await look(adapter, input, json(body));
      expect(sent[0]?.headers.get(header)).toBe(KEY);
      expect(JSON.stringify([answer, sent[0]?.url, sent[0]?.body])).not.toContain(KEY);
      const refused = await failure(look(adapter, input, json(captured.abuseRefused, { status: 403 })));
      expect(refused).toMatchObject({ status: "unavailable", message: "The source refused Darshan’s key. It may be mistyped or no longer valid." });
      expect(JSON.stringify(refused)).not.toContain(KEY);
      // A redirect, even to its own host, must not carry the key or the search along.
      expect(await failure(look(adapter, input, () => new Response(null, { status: 302, headers: { location: `https://${[...adapter.hosts][0] ?? ""}/x` } })))).toMatchObject({ message: "The source pointed to another address, so Darshan stopped." });
      expect(fetch).toHaveBeenCalledTimes(1);
    }
  });

  it("covers only the kinds of address and hash that each one knows", () => {
    const who = (input: Indicator) => SOURCES.filter((source) => covers(source, input)).map(({ id }) => id);
    expect(who(ip("2001:db8::1"))).toEqual(["rdap", "ripestat", "internetdb", "urlscan"]);
    expect(who({ type: "hash", value: "a".repeat(32) })).toEqual(["urlhaus", "threatfox"]);
    expect(who({ type: "hash", value: "a".repeat(40) })).toEqual([]);
    expect(who({ type: "hash", value: SHA256 })).toEqual(["urlhaus", "threatfox", "urlscan"]);
  });
});

describe("URLhaus", () => {
  it("asks about a host and reads its addresses, without who reported them", async () => {
    const answer = await look(urlhaus, domain("vektorex.com"), json(captured.urlhausHost));
    expect(answer.sent[0]).toMatchObject({ method: "POST", body: "host=vektorex.com" });
    expect(answer.sent[0]?.url.href).toBe("https://urlhaus-api.abuse.ch/v1/host/");
    expect(answer.sourceUrl).toBe("https://urlhaus.abuse.ch/host/vektorex.com/");
    expect(pairs(answer)).toEqual([
      ["Listed by Spamhaus", "Hacked site used for malware"], ["First reported", "2019-01-15 07:09:01 UTC"],
      ["Malware address", "http://vektorex.com/source/Z/5016223.exe, online, added 2019-02-11, tagged AZORult exe"],
    ]);
    expect(answer.findings[2]?.sourceUrl).toBe("https://urlhaus.abuse.ch/url/121319/");
    expect(answer.notes.join()).toContain("120 addresses");
    expect(JSON.stringify(answer.findings)).not.toMatch(/reporter|abuse_ch/);
  });

  it("reads one address and the files it served", async () => {
    const value = captured.urlhausUrl.url;
    const answer = await look(urlhaus, { type: "url", value }, json(captured.urlhausUrl));
    expect(new URLSearchParams(answer.sent[0]?.body).get("url")).toBe(value);
    expect(pairs(answer).filter(([title]) => title === "File it served")).toEqual([
      ["File it served", "dc9f3b226bccb2f1fd4810cde541e5a10d59a1fe683f4a9462293b6ade8d8403, doc, seen 2019-01-19"],
      ["File it served", "01fa56184fcaa42b6ee1882787a34098c79898c182814774fd81dc18a6af0b00, Heodo, doc, seen 2019-01-19"],
    ]);
    expect(JSON.stringify(answer.findings)).not.toContain("Cryptolaemus");
  });

  it("reads a file by either hash", async () => {
    const md5 = await look(urlhaus, { type: "hash", value: "12c8aec5766ac3e6f26f2505e2f4a8f2" }, json(captured.urlhausPayload));
    expect(md5.sent[0]?.body).toBe("md5_hash=12c8aec5766ac3e6f26f2505e2f4a8f2");
    expect(pairs(md5)).toContainEqual(["Malware family", "Heodo"]);
    expect((await look(urlhaus, { type: "hash", value: SHA256 }, json({ query_status: "no_results" }))).sent[0]?.body).toBe(`sha256_hash=${SHA256}`);
  });

  it("tells nothing known from not accepted", async () => {
    expect((await look(urlhaus, domain("debian.org"), json({ query_status: "no_results" }))).status).toBe("empty");
    expect(await failure(look(urlhaus, domain("debian.org"), json({ query_status: "invalid_host" })))).toMatchObject({ status: "unavailable", message: "The source did not accept this search." });
  });
});

describe("ThreatFox", () => {
  it("reads entries about an address, with the source’s own confidence", async () => {
    const answer = await look(threatfox, ip("139.180.203.104"), json(captured.threatfoxIoc));
    expect(JSON.parse(answer.sent[0]?.body ?? "")).toEqual({ query: "search_ioc", search_term: "139.180.203.104", exact_match: false });
    expect(pairs(answer)).toEqual([["Malware control server", "139.180.203.104:443, Cobalt Strike, ThreatFox is 75% confident, first seen 2020-12-06"]]);
    expect(answer.findings[0]?.sourceUrl).toBe("https://threatfox.abuse.ch/ioc/12/");
    expect(JSON.stringify(answer.findings)).not.toMatch(/reporter|abuse_ch/);
  });

  it("leaves out entries that only share letters with the search", async () => {
    const entry = (ioc: string, id: number) => ({ ...captured.threatfoxIoc.data[0], ioc, id });
    const data = ["example.com", "c2.example.com:8080", "https://a.example.com/x?y", "notexample.com", "example.com.evil.net", "https://evil.net/example.com"].map(entry);
    const answer = await look(threatfox, domain("example.com"), json({ query_status: "ok", data }));
    expect(pairs(answer).map(([, value]) => value?.split(",")[0])).toEqual(["example.com", "c2.example.com:8080", "https://a.example.com/x?y"]);
    expect((await look(threatfox, ip("1.2.3.4"), json({ query_status: "ok", data: [entry("11.2.3.4:80", 1), entry("1.2.3.40:80", 2)] }))).status).toBe("empty");
  });

  it("searches by hash, and knows its way of saying nothing", async () => {
    const answer = await look(threatfox, { type: "hash", value: SHA256 }, json(captured.threatfoxHash));
    expect(JSON.parse(answer.sent[0]?.body ?? "")).toEqual({ query: "search_hash", hash: SHA256 });
    expect(answer.findings).toHaveLength(2);
    expect((await look(threatfox, domain("debian.org"), json({ query_status: "no_result", data: "Your search did not yield any results" }))).status).toBe("empty");
  });
});

describe("urlscan.io", () => {
  it("searches past scans and never asks for one", async () => {
    const answer = await look(urlscan, domain("debian.org"), json(captured.urlscan), "");
    const [request] = answer.sent;
    expect([request?.method, request?.url.pathname, request?.url.searchParams.get("q"), request?.headers.has("api-key")]).toEqual(["GET", "/api/v1/search/", 'page.domain:"debian.org"', false]);
    expect(pairs(answer)).toEqual([["Scan of 2026-12-31", "http://security.debian.org/ led to https://www.debian.org/security/, 2001:67c:2564:a119::77, AS1133, status 200, titled “Debian -- Security Information”"]]);
    expect(answer.findings[0]?.sourceUrl).toBe("https://urlscan.io/result/01a2ce6d-abb5-773d-bfbb-6d28dbe0da06/");
    expect(answer.notes.join(" ")).toMatch(/last 30 days.*not a verdict.*140 scans match/);
    expect((await look(urlscan, domain("x.example.com"), json({ ...captured.urlscan, results: [], total: 0 }))).status).toBe("empty");
  });

  it("cannot be talked into a different search", async () => {
    const query = async (input: Indicator) => (await look(urlscan, input, json(captured.urlscan))).sent[0]?.url.searchParams.get("q");
    const value = 'https://a.com/"\\ OR page.domain:b.com';
    expect(await query({ type: "url", value })).toBe('page.url.keyword:"https://a.com/\\"\\\\ OR page.domain:b.com" OR task.url.keyword:"https://a.com/\\"\\\\ OR page.domain:b.com"');
    expect(await query(ip("2001:db8::1"))).toBe('page.ip:"2001:db8::1"');
  });

  it("waits as long as its own headers say", async () => {
    await failure(look(urlscan, domain("a.com"), () => new Response("", { status: 429, headers: { "x-rate-limit-reset-after": "51" } })));
    await failure(look(greynoise, ip("1.1.1.1"), () => new Response("", { status: 429, headers: { "x-ratelimit-reset": String(Math.floor(Date.now() / 1_000) + 3_600) } })));
    const waits = (limits.block.mock.calls as unknown as [string, string][]).map(([, until]) => Math.round((Date.parse(until) - Date.now()) / 1_000));
    expect(waits[0]).toBeGreaterThan(45);
    expect(waits[0]).toBeLessThan(55);
    expect(waits[1]).toBeGreaterThan(3_590);
  });
});

describe("GreyNoise", () => {
  it("runs only when asked, and reads what is known", async () => {
    expect(greynoise.manualOnly).toBe(true);
    const answer = await look(greynoise, ip("71.6.135.131"), json(captured.greynoise));
    expect(answer.sent[0]?.url.href).toBe("https://api.greynoise.io/v3/community/71.6.135.131");
    expect(pairs(answer)).toEqual([["Scans the internet", "Yes"], ["Common service", "Not known as one"], ["Run by", "Shodan.io"], ["GreyNoise’s label", "benign"], ["Last seen", "2027-01-01"]]);
  });

  it("reads its 404 as not seen", async () => {
    expect(await look(greynoise, ip("1.1.1.1"), json(captured.greynoiseUnknown, { status: 404 }))).toMatchObject({ status: "empty", findings: [] });
  });
});

describe("email addresses in links", () => {
  it.each([
    ["https://a.com/?e=jane.doe@corp.example.com&x=1", `https://a.com/?e=${EMAIL_REMOVED}&x=1`],
    ["https://a.com/#jane%40corp.com", `https://a.com/#${EMAIL_REMOVED}`],
    ["https://a.com/r?u=b%253Fe%253D-jane%2540corp.com", `https://a.com/r?u=b%253Fe%${EMAIL_REMOVED}`],
    ["https://medium.com/@someone/post", "https://medium.com/@someone/post"],
  ])("%s", (before, after) => {
    expect(withoutEmails({ list: [before], n: 1, none: null })).toEqual({ list: [after], n: 1, none: null });
  });

  it("are removed from the raw value too", async () => {
    const [scan] = captured.urlscan.results;
    const answer = await look(urlscan, domain("debian.org"), json({ ...captured.urlscan, results: [{ ...scan, task: { ...scan?.task, url: "https://x.debian.org/?to=victim@corp.com" } }] }));
    expect(JSON.stringify(answer.findings)).not.toContain("victim");
  });
});

describe("keys and source health", () => {
  beforeEach(async () => {
    await env.DB.batch(["lookup_cache", "source_health", "source_usage", "source_limits", "sessions", "user_rate_limits"].map((table) => env.DB.prepare(`DELETE FROM ${table}`)));
  });
  const health = async (over: object = {}) => {
    const response = await callAsOwner("/api/source-health", { env: { ...configured, ...over } });
    const text = await response.text();
    return { text, ...sourceHealthSchema.parse(JSON.parse(text)) };
  };
  const find = ({ sources }: Awaited<ReturnType<typeof health>>, id: string) => sources.find((source) => source.id === id);

  it("turns sources off without a usable key, and says only the key’s name", async () => {
    for (const value of [undefined, "", "  ", "\u0016", "has a space", "né-clé-123456"]) expect(isConfigured(urlhaus, { ...configured, ...(value === undefined ? {} : { ABUSE_CH_AUTH_KEY: value }) }), String(value)).toBe(false);
    expect(isConfigured(urlscan, configured)).toBe(true);
    const list = sourceListSchema.parse(await (await callAsOwner("/api/sources")).json());
    expect(list.sources.filter(({ configured: on }) => !on).map(({ id }) => id)).toEqual(["urlhaus", "threatfox"]);
    const without = await health();
    expect(find(without, "urlhaus")).toMatchObject({ configured: false, lastStatus: null, key: { name: "ABUSE_CH_AUTH_KEY", required: true, added: false } });
    expect(find(without, "urlscan")).toMatchObject({ configured: true, key: { required: false, added: false } });
    const added = await health({ ABUSE_CH_AUTH_KEY: `${KEY}\r\n` });
    expect(find(added, "threatfox")).toMatchObject({ configured: true, key: { added: true } });
    expect(added.text).not.toContain(KEY);
  });

  it("adds up the week, the limit used and the waits", async () => {
    const answer: SourceAnswer = { status: "empty", findings: [], retrievedAt: "", sourceUrl: "", warnings: [], notes: [] };
    const now = Date.now();
    const at = (days: number) => new Date(now - days * 86_400_000);
    await env.DB.batch([
      ...recordOutcome(env.DB, "greynoise", answer, 100, at(8)), ...recordOutcome(env.DB, "greynoise", answer, 100, at(3)),
      ...recordOutcome(env.DB, "greynoise", { status: "unavailable", message: "Down." }, 200, at(1)), ...recordOutcome(env.DB, "greynoise", { status: "rate_limited", message: "Slow." }, 300, at(0)),
      ...recordOutcome(env.DB, "urlscan", answer, 10, at(1)), ...recordOutcome(env.DB, "urlscan", answer, 10, at(0)),
      ...recordOutcome(env.DB, "map-quakes-week", answer, 10, at(0)),
      env.DB.prepare("INSERT INTO source_limits VALUES ('host:api.greynoise.io', '2999-01-01T00:00:00.000Z'), ('source:crtsh', '2999-01-01T00:00:00.000Z'), ('host:urlscan.io', '2001-01-01T00:00:00.000Z')"),
    ]);
    const found = await health();
    expect(find(found, "greynoise")).toMatchObject({ lastStatus: "rate_limited", lastMessage: "Slow.", week: { requests: 3, rateLimited: 1, failures: 1, averageMs: 200 }, quota: { used: 2, most: 25, days: 7 }, waitUntil: "2999-01-01T00:00:00.000Z" });
    expect(find(found, "urlscan")).toMatchObject({ quota: { used: 1, most: 500, days: 1 }, waitUntil: null });
    expect(find(found, "crtsh")?.waitUntil).toBe("2999-01-01T00:00:00.000Z");
    expect(find(found, "dns")).toMatchObject({ lastStatus: null, week: { requests: 0, averageMs: 0 }, quota: null, key: null });
    expect(found.feeds.map(({ id }) => id)).toEqual(["map-quakes-week"]);
  });

  it("does not count Darshan’s own spacing as the source failing", async () => {
    const adapter: SourceAdapter = { ...urlscan, id: "spaced", minIntervalMs: 60_000, lookup: () => Promise.resolve({ status: "empty", findings: [], retrievedAt: new Date().toISOString(), sourceUrl: "", warnings: ["part"], notes: [] }) };
    const run = async () => {
      const pending: Promise<unknown>[] = [];
      const result = await runLookup(adapter, domain("a.com"), configured, (promise) => pending.push(promise));
      await Promise.all(pending);
      return result.status;
    };
    expect([await run(), await run()]).toEqual(["empty", "rate_limited"]);
    expect(await env.DB.prepare("SELECT requests, rate_limited FROM source_usage WHERE source_id = 'spaced'").first()).toEqual({ requests: 1, rate_limited: 0 });
  });
});

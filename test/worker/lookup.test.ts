import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { apiErrorSchema } from "../../src/shared/api";
import type { Indicator } from "../../src/shared/indicator";
import { lookupResponseSchema, sourceListSchema, type SourceAnswer } from "../../src/shared/lookup";
import type { Env } from "../../src/worker/env";
import { cleanUp } from "../../src/worker/jobs/clean-up";
import { createClient, retryTime } from "../../src/worker/sources/http";
import { runLookup } from "../../src/worker/sources/run";
import { claimTurn, countLookup, limitStore, USER_LIMIT } from "../../src/worker/sources/store";
import { SourceError, type SourceAdapter } from "../../src/worker/sources/types";
import { call, callAsOwner, configured, ORIGIN, OWNER_ID } from "./helpers";

const DOMAIN: Indicator = { type: "domain", value: "example.com" };
let logged: string[];

beforeEach(async () => {
  await env.DB.batch(
    ["lookup_cache", "source_health", "source_usage", "source_limits", "user_rate_limits", "sessions"].map((table) => env.DB.prepare(`DELETE FROM ${table}`)),
  );
  vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("unexpected outbound request"));
  logged = [];
  for (const level of ["log", "warn", "error"] as const) {
    vi.spyOn(console, level).mockImplementation((line: unknown) => {
      logged.push(String(line));
    });
  }
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe("source client", () => {
  const client = () => createClient(new Set(["a.source.example", "b.source.example"]), limitStore(env.DB), { sleep: () => Promise.resolve() });
  const get = (url = "https://a.source.example/x", maxBytes?: number) =>
    client().getJson({ url, accept: "application/json", schema: z.object({ n: z.number() }), ...(maxBytes ? { maxBytes } : {}) });
  const failure = async (promise: Promise<unknown>) => {
    const error: unknown = await promise.catch((e: unknown) => e);
    if (!(error instanceof SourceError)) throw new Error("expected a SourceError");
    return error.failure;
  };
  const answer = (...responses: (() => Response | Promise<Response>)[]) => {
    const spy = vi.mocked(fetch);
    spy.mockReset();
    for (const respond of responses) spy.mockImplementationOnce(async () => respond());
    return spy;
  };
  const redirect = (location: string) => () => new Response(null, { status: 302, headers: { location } });

  it("returns a checked answer", async () => {
    const spy = answer(() => Response.json({ n: 1 }));
    expect(await get()).toEqual({ found: true, body: { n: 1 }, url: "https://a.source.example/x" });
    expect(spy.mock.calls[0]?.[1]).toMatchObject({ redirect: "manual", headers: { "User-Agent": "osint-workbench/1.0" } });
  });

  it.each(["https://evil.example/", "http://a.source.example/", "https://a.source.example:8443/", "https://u:p@a.source.example/", "https://a.source.example.evil.example/"])(
    "never requests %s",
    async (url) => {
      const spy = answer();
      expect((await failure(get(url))).status).toBe("unavailable");
      expect(spy).not.toHaveBeenCalled();
      // Nor after a redirect.
      answer(redirect(url));
      expect((await failure(get())).status).toBe("unavailable");
      expect(spy).toHaveBeenCalledTimes(1);
    },
  );

  it("follows redirects between allowed hosts, up to a limit", async () => {
    answer(redirect("https://b.source.example/y"), () => Response.json({ n: 2 }));
    expect(await get()).toMatchObject({ url: "https://b.source.example/y" });
    const loop = answer(...Array.from({ length: 9 }, () => redirect("/again")));
    expect((await failure(get())).message).toMatch(/too many/);
    expect(loop).toHaveBeenCalledTimes(4);
  });

  it("retries once after a server error, and only once", async () => {
    answer(() => new Response("", { status: 502 }), () => Response.json({ n: 3 }));
    expect(await get()).toMatchObject({ found: true });
    const spy = answer(...Array.from({ length: 3 }, () => () => new Response("", { status: 503 })));
    expect(await failure(get())).toEqual({ status: "unavailable", message: "The source answered with status 503.", sourceUrl: "https://a.source.example/x" });
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it("does not retry a 429, and remembers it for every instance and only that host", async () => {
    const spy = answer(() => new Response("", { status: 429, headers: { "retry-after": "120" } }));
    const first = await failure(get());
    expect(first.status).toBe("rate_limited");
    expect(Date.parse(first.retryAt ?? "") - Date.now()).toBeGreaterThan(110_000);
    expect(spy).toHaveBeenCalledTimes(1);

    answer(() => Response.json({ n: 4 }));
    expect(await failure(get())).toMatchObject({ status: "rate_limited", retryAt: first.retryAt });
    expect(fetch).not.toHaveBeenCalled();
    expect(await get("https://b.source.example/x")).toMatchObject({ found: true });
  });

  it("separates 404 from every other failure", async () => {
    answer(() => new Response("", { status: 404 }));
    expect(await get()).toEqual({ found: false, url: "https://a.source.example/x" });
    for (const respond of [
      () => new Response("", { status: 403 }),
      () => new Response("<html>"),
      () => new Response(""),
      () => Response.json({ n: "1" }),
      () => Response.json({}),
      () => Promise.reject(new TypeError("network")),
      () => Promise.reject(new DOMException("slow", "TimeoutError")),
    ]) {
      answer(respond);
      expect((await failure(get())).status).toBe("unavailable");
    }
  });

  it("stops reading an answer that is too large", async () => {
    let sent = 0;
    const endless = new ReadableStream<Uint8Array>({ pull(controller) { sent++; controller.enqueue(new Uint8Array(1_024)); } });
    answer(() => new Response(endless));
    expect((await failure(get(undefined, 4_096))).message).toMatch(/too large/);
    expect(sent).toBeLessThan(20);
  });

  it("reads Retry-After as seconds or a date, and caps nonsense", () => {
    const now = Date.parse("2026-01-01T00:00:00Z");
    expect(retryTime("30", now)).toBe("2026-01-01T00:00:30.000Z");
    expect(retryTime("Thu, 01 Jan 2026 00:10:00 GMT", now)).toBe("2026-01-01T00:10:00.000Z");
    for (const value of [null, "", "soon", "-5", "0", "Wed, 01 Jan 2025 00:00:00 GMT"]) expect(retryTime(value, now)).toBe("2026-01-01T00:01:00.000Z");
    expect(retryTime("99999999999", now)).toBe("2026-01-02T00:00:00.000Z");
  });
});

describe("runLookup", () => {
  const answer = (over: Partial<SourceAnswer> = {}): SourceAnswer => ({
    status: "empty", findings: [], retrievedAt: new Date().toISOString(), sourceUrl: "https://a.source.example/x", warnings: [], notes: [], ...over,
  });
  const lookup = vi.fn<SourceAdapter["lookup"]>();
  const adapter: SourceAdapter = {
    id: "fake", name: "Fake", description: "", accepts: ["domain"], hosts: new Set(), cacheTtlSeconds: 60, minIntervalMs: 0, limit: "", termsUrl: "", linksOpen: true, lookup,
  };
  const run = async (over: Partial<SourceAdapter> = {}, requestEnv: Env = configured) => {
    const pending: Promise<unknown>[] = [];
    const result = await runLookup({ ...adapter, ...over }, DOMAIN, requestEnv, (promise) => pending.push(promise));
    await Promise.all(pending);
    return lookupResponseSchema.parse(result);
  };
  const failing = () => lookup.mockRejectedValue(new SourceError({ status: "unavailable", message: "Down." }));

  beforeEach(() => {
    lookup.mockReset();
  });

  it("serves a fresh answer from the cache", async () => {
    lookup.mockResolvedValue(answer());
    expect(await run()).toMatchObject({ status: "empty", cached: false, stale: null });
    expect(await run()).toMatchObject({ status: "empty", cached: true, stale: null });
    expect(lookup).toHaveBeenCalledTimes(1);
  });

  it("serves an expired answer with its age when the source fails", async () => {
    const retrievedAt = new Date(Date.now() - 3_600_000).toISOString();
    lookup.mockResolvedValue(answer({ retrievedAt }));
    await run();
    failing();
    expect(await run()).toMatchObject({ status: "empty", cached: true, retrievedAt, stale: { status: "unavailable", message: "Down." } });
  });

  it("replaces an expired answer when the source works", async () => {
    lookup.mockResolvedValue(answer({ retrievedAt: new Date(Date.now() - 3_600_000).toISOString() }));
    await run();
    lookup.mockResolvedValue(answer({ notes: ["new"] }));
    expect(await run()).toMatchObject({ cached: false, notes: ["new"] });
  });

  it("never caches a failure or a partial answer", async () => {
    failing();
    expect(await run()).toEqual({ status: "unavailable", message: "Down." });
    lookup.mockResolvedValue(answer({ warnings: ["part missing"] }));
    await run();
    expect(await env.DB.prepare("SELECT count(*) AS n FROM lookup_cache").first("n")).toBe(0);
  });

  it("turns a crash in an adapter into unavailable, without logging its message", async () => {
    lookup.mockRejectedValue(new Error("example.com PRIVATE"));
    expect((await run()).status).toBe("unavailable");
    expect(logged.join()).toContain("adapter_error");
    expect(logged.join()).not.toContain("PRIVATE");
  });

  it("does not ask a source whose key is missing", async () => {
    expect((await run({ requiresKey: "ABUSE_CH_AUTH_KEY" }, { ...configured, ABUSE_CH_AUTH_KEY: "" })).status).toBe("not_configured");
    expect(lookup).not.toHaveBeenCalled();
  });

  it("spaces out requests to a source with a minimum gap", async () => {
    lookup.mockResolvedValue(answer({ warnings: ["so it is not cached"] }));
    expect((await run({ minIntervalMs: 60_000 })).status).toBe("empty");
    expect(await run({ minIntervalMs: 60_000 })).toMatchObject({ status: "rate_limited" });
    expect(lookup).toHaveBeenCalledTimes(1);
  });

  it("still answers when the database is down", async () => {
    lookup.mockResolvedValue(answer());
    const broken = { prepare: () => ({ bind: () => ({ first: () => Promise.reject(new Error("D1")) }) }), batch: () => Promise.reject(new Error("D1")) } as unknown as D1Database;
    expect((await run({}, { ...configured, DB: broken })).status).toBe("empty");
  });

  it("counts each outcome and keeps the last success", async () => {
    lookup.mockResolvedValue(answer({ warnings: ["x"] }));
    await run();
    failing();
    await run();
    lookup.mockRejectedValue(new SourceError({ status: "rate_limited", message: "Slow down." }));
    await run();
    expect(await env.DB.prepare("SELECT requests, successes, rate_limited, failures FROM source_usage").first()).toEqual({ requests: 3, successes: 1, rate_limited: 1, failures: 1 });
    const health = await env.DB.prepare("SELECT * FROM source_health").first();
    expect(health).toMatchObject({ last_status: "rate_limited", last_message: "Slow down." });
    expect(health?.last_success_at).toBeTruthy();
  });
});

describe("shared limits", () => {
  it("lets one of many simultaneous requests through", async () => {
    const now = new Date();
    const turns = await Promise.all(Array.from({ length: 8 }, () => claimTurn(env.DB, "s", 1_000, now)));
    expect(turns.filter((turn) => turn.ok)).toHaveLength(1);
    expect((await claimTurn(env.DB, "s", 1_000, new Date(now.getTime() + 1_000))).ok).toBe(true);
  });

  it("limits each user by the minute", async () => {
    const now = new Date("2026-01-01T00:00:30Z");
    for (let i = 0; i < USER_LIMIT.lookups; i++) expect(await countLookup(env.DB, 1, now)).toBeNull();
    expect(await countLookup(env.DB, 1, now)).toBe("2026-01-01T00:01:00.000Z");
    expect(await countLookup(env.DB, 2, now)).toBeNull();
    expect(await countLookup(env.DB, 1, new Date("2026-01-01T00:01:00Z"))).toBeNull();
  });
});

describe("lookup route", () => {
  const post = (source: string, body: unknown, headers: Record<string, string> = {}) =>
    callAsOwner(`/api/lookup/${source}`, { method: "POST", headers: { origin: ORIGIN, "content-type": "application/json", ...headers }, body: typeof body === "string" ? body : JSON.stringify(body) });
  const code = async (response: Response) => apiErrorSchema.parse(await response.json()).error.code;
  const serveDns = () => vi.mocked(fetch).mockImplementation(() => Promise.resolve(Response.json({ Status: 0 })));

  it("is closed to signed-out visitors and other sites", async () => {
    expect((await call("/api/lookup/dns", { method: "POST", headers: { origin: ORIGIN }, body: "{}" })).status).toBe(401);
    expect((await call("/api/sources")).status).toBe(401);
    expect((await post("dns", { indicator: DOMAIN }, { origin: "https://evil.example" })).status).toBe(403);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("lists the sources", async () => {
    const { sources } = sourceListSchema.parse(await (await callAsOwner("/api/sources")).json());
    expect(sources.find(({ id }) => id === "dns")).toMatchObject({ accepts: ["domain"], configured: true, manualOnly: false });
  });

  it.each([
    ["not JSON", "dns", "{", 400, "invalid_request"],
    ["no indicator", "dns", {}, 400, "invalid_request"],
    ["an unknown type", "dns", { indicator: { type: "person", value: "x" } }, 400, "invalid_request"],
    ["a private address", "dns", { indicator: { type: "ip", value: "10.0.0.1" } }, 400, "invalid_indicator"],
    ["the wrong type", "dns", { indicator: { type: "domain", value: "8.8.8.8" } }, 400, "invalid_indicator"],
    ["a non-standard form", "dns", { indicator: { type: "domain", value: "EXAMPLE.com" } }, 400, "invalid_indicator"],
    ["a type the source does not cover", "dns", { indicator: { type: "cve", value: "CVE-2024-3094" } }, 400, "not_accepted"],
    ["an unknown source", "nope", { indicator: DOMAIN }, 404, "unknown_source"],
    ["an enormous body", "dns", "x".repeat(20_000), 413, "too_large"],
  ])("refuses %s without asking anyone", async (_name, source, body, status, expected) => {
    const response = await post(source, body);
    expect(response.status).toBe(status);
    expect(await code(response)).toBe(expected);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("answers, and logs the source and status but never the search", async () => {
    serveDns();
    const response = await post("dns", { indicator: DOMAIN });
    expect(response.status).toBe(200);
    expect(lookupResponseSchema.parse(await response.json()).status).toBe("empty");
    const line = logged.map((entry) => JSON.parse(entry) as Record<string, unknown>).find(({ event }) => event === "lookup");
    expect(line).toMatchObject({ source: "dns", status: "empty", cached: false });
    expect(logged.join()).not.toContain("example.com");
  });

  it("stops a user who sends too many", async () => {
    const window = Math.floor(Date.now() / 60_000) * 60;
    for (const start of [window, window + 60]) {
      await env.DB.prepare("INSERT INTO user_rate_limits VALUES (?, ?, ?)").bind(OWNER_ID, start, USER_LIMIT.lookups).run();
    }
    const response = await post("dns", { indicator: DOMAIN });
    expect(response.status).toBe(429);
    expect(Number(response.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe("daily clean-up", () => {
  it("deletes what is past its date and keeps the rest", async () => {
    const now = new Date("2026-06-01T08:00:00.000Z");
    const cache = (value: string, deleteAfter: string) =>
      env.DB.prepare("INSERT INTO lookup_cache VALUES ('s', 'domain', ?, 'ok', '{}', 'u', '2026-01-01', '2026-01-01', ?)").bind(value, deleteAfter);
    const usage = (day: string) => env.DB.prepare("INSERT INTO source_usage (source_id, day) VALUES ('s', ?)").bind(day);
    const limit = (key: string, until: string) => env.DB.prepare("INSERT INTO source_limits VALUES (?, ?)").bind(key, until);
    const seconds = now.getTime() / 1_000;
    await env.DB.batch([
      cache("old", "2026-05-31T00:00:00.000Z"), cache("kept", "2026-06-02T00:00:00.000Z"),
      usage("2026-01-01"), usage("2026-05-31"),
      limit("old", "2026-05-31T00:00:00.000Z"), limit("kept", "2026-06-02T00:00:00.000Z"),
      env.DB.prepare("INSERT INTO user_rate_limits VALUES (1, ?, 1), (1, ?, 1)").bind(seconds - 200_000, seconds),
      ...["20260101000000", "20260531000000"].map((slice) => env.DB.prepare("INSERT INTO headline_slices VALUES (1, ?, 0, '[]', 'u', '2026-01-01')").bind(slice)),
    ]);
    expect(await cleanUp(env.DB, now)).toEqual({ lookup_cache: 1, source_usage: 1, source_limits: 1, user_rate_limits: 1, sessions: 0, guest_sessions: 0, guest_passes: 0, alert_hits: 0, watchlist_changes: 0, headline_slices: 1 });
    expect(await env.DB.prepare("SELECT indicator_value FROM lookup_cache").first("indicator_value")).toBe("kept");
  });
});

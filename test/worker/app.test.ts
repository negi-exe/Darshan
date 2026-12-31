import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { apiErrorSchema, LATEST_MIGRATION, systemStatusSchema } from "../../src/shared/api";
import { call, callAsOwner, configured, ORIGIN } from "./helpers";

let logged: string[];

beforeEach(() => {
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

describe("same-origin rule", () => {
  const post = (headers: Record<string, string>) => callAsOwner("/api/session", { method: "POST", headers });

  it("lets a same-origin write through to routing", async () => {
    // 404, not 403: the request passed the check, and no POST route exists yet.
    expect((await post({ origin: ORIGIN, "sec-fetch-site": "same-origin" })).status).toBe(404);
    expect((await post({ origin: ORIGIN })).status).toBe(404);
  });

  it.each([
    ["no Origin", {}],
    ["another site", { origin: "https://evil.example", "sec-fetch-site": "cross-site" }],
    ["a sibling workers.dev site", { origin: "https://other.example.workers.dev", "sec-fetch-site": "same-site" }],
    ["an opaque origin", { origin: "null" }],
    ["plain http", { origin: ORIGIN.replace("https", "http") }],
    ["conflicting headers", { origin: ORIGIN, "sec-fetch-site": "cross-site" }],
  ])("refuses a write with %s", async (_name, headers) => {
    const response = await post(headers);
    expect(response.status).toBe(403);
    expect(apiErrorSchema.parse(await response.json()).error.code).toBe("cross_origin");
  });

  it("refuses API reads started by another site but allows links to pages", async () => {
    const headers = { "sec-fetch-site": "cross-site" };
    expect((await callAsOwner("/api/session", { headers })).status).toBe(403);
    expect((await callAsOwner("/system", { headers })).status).toBe(200);
  });

  it("is not fooled by an encoded address that still routes to the API", async () => {
    expect((await callAsOwner("/%61pi/session")).headers.get("content-type")).toContain("application/json");
    expect((await callAsOwner("/%61pi/session", { headers: { "sec-fetch-site": "cross-site" } })).status).toBe(403);
  });
});

describe("responses", () => {
  it.each(["/", "/api/session", "/api/unknown", "/assets/app-abc123.js"])("sets every security header on %s", async (path) => {
    const { headers } = await callAsOwner(path);
    expect(headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
    expect(headers.get("x-content-type-options")).toBe("nosniff");
    expect(headers.get("x-frame-options")).toBe("DENY");
    expect(headers.get("referrer-policy")).toBe("no-referrer");
    expect(headers.get("cross-origin-opener-policy")).toBe("same-origin");
    expect(headers.get("cross-origin-resource-policy")).toBe("same-origin");
    expect(headers.get("strict-transport-security")).toContain("max-age=");
    expect(headers.get("access-control-allow-origin")).toBeNull();
  });

  it.each(["/auth/start", "/auth/callback", "/auth/sign-in.css"])("sets security headers on the public route %s", async (path) => {
    const { headers } = await call(path);
    expect(headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
    expect(headers.get("x-content-type-options")).toBe("nosniff");
    expect(headers.get("referrer-policy")).toBe("no-referrer");
    expect(headers.get("cache-control")).toBe("no-store");
  });

  it("caches hashed files only, and never in shared caches", async () => {
    expect((await callAsOwner("/assets/app-abc123.js")).headers.get("cache-control")).toBe("private, max-age=31536000, immutable");
    expect((await callAsOwner("/system")).headers.get("cache-control")).toBe("private, no-cache");
    expect((await callAsOwner("/api/session")).headers.get("cache-control")).toBe("no-store");
  });

  it("answers 404 for a missing build file instead of the app page", async () => {
    expect((await callAsOwner("/assets/gone.js")).status).toBe(404);
  });

  it("answers unknown API routes with JSON", async () => {
    const response = await callAsOwner("/api/unknown");
    expect(response.status).toBe(404);
    expect(apiErrorSchema.parse(await response.json()).error.code).toBe("not_found");
  });

  it("refuses writes to pages", async () => {
    expect((await callAsOwner("/system", { method: "POST", headers: { origin: ORIGIN } })).status).toBe(405);
  });

  it("hides internal errors and still sets headers", async () => {
    const broken = { ...configured, ASSETS: { fetch: () => Promise.reject(new Error("secret detail")) } as unknown as Fetcher };
    const response = await callAsOwner("/", { env: broken });
    expect(response.status).toBe(500);
    expect(await response.text()).not.toContain("secret detail");
    expect(response.headers.get("content-security-policy")).toBeTruthy();
    expect(logged.join()).toContain("unhandled_error");
    expect(logged.join()).not.toContain("secret detail");
  });

  it("logs the route and status but not the address asked for", async () => {
    await callAsOwner("/api/session?q=private-search-term");
    await callAsOwner("/api/private-search-term");
    expect(logged).toHaveLength(2);
    expect(JSON.parse(logged[0] ?? "")).toMatchObject({ event: "request", method: "GET", route: "/api/session", status: 200 });
    expect(logged.join()).not.toContain("private-search-term");
  });
});

describe("GET /api/system", () => {
  const status = async (requestEnv = configured) =>
    systemStatusSchema.parse(await (await callAsOwner("/api/system", { env: requestEnv })).json()).database;

  it("reports a fully migrated database", async () => {
    const database = await status();
    expect(database.status).toBe("ready");
    expect(database.appliedMigrations.map((m) => m.name)).toEqual(env.TEST_MIGRATIONS.map((m) => m.name));
    expect(Number.isNaN(Date.parse(database.appliedMigrations[0]?.appliedAt ?? ""))).toBe(false);
  });

  it("reports missing migrations", async () => {
    const row = await env.DB.prepare("SELECT * FROM d1_migrations WHERE name = ?").bind(LATEST_MIGRATION).first<{ id: number; name: string; applied_at: string }>();
    await env.DB.prepare("DELETE FROM d1_migrations WHERE name = ?").bind(LATEST_MIGRATION).run();
    try {
      expect((await status()).status).toBe("behind");
    } finally {
      await env.DB.prepare("INSERT INTO d1_migrations (id, name, applied_at) VALUES (?, ?, ?)").bind(row?.id, row?.name, row?.applied_at).run();
    }
  });

  it("says unavailable, not empty, when the database fails", async () => {
    // The session check must still work, or the request would be refused before it got this far.
    const broken = {
      prepare: (sql: string) => {
        if (sql.includes("FROM sessions")) return env.DB.prepare(sql);
        throw new Error("D1_ERROR");
      },
    } as unknown as D1Database;
    expect(await status({ ...configured, DB: broken })).toEqual({ status: "unavailable", latestMigration: LATEST_MIGRATION, appliedMigrations: [] });
  });

  it("knows the newest migration file", () => {
    expect(env.TEST_MIGRATIONS.at(-1)?.name).toBe(LATEST_MIGRATION);
  });
});

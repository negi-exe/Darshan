import { generateKeyPair, SignJWT, UnsecuredJWT } from "jose";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { apiErrorSchema } from "../../src/shared/api";
import { clearKeyCache } from "../../src/worker/auth/access";
import type { Env } from "../../src/worker/env";
import { assetFetch, AUDIENCE, call, configured, OWNER, publicJwk, serveSigningKeys, TEAM, token } from "./helpers";

const withToken = (jwt: string) => ({ headers: { "cf-access-jwt-assertion": jwt } });
const without = (name: keyof Env): Env => {
  const copy = { ...configured };
  Reflect.deleteProperty(copy, name);
  return copy;
};

beforeEach(() => {
  clearKeyCache();
  assetFetch.mockClear();
  serveSigningKeys();
  vi.spyOn(console, "log").mockReturnValue();
  vi.spyOn(console, "warn").mockReturnValue();
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe("signed-out requests", () => {
  it.each(["/", "/system", "/index.html", "/theme.js", "/assets/app-abc123.js", "/api", "/api/session", "/api/system", "/api/unknown", "//api/session"])(
    "refuses %s before anything is served",
    async (path) => {
      const response = await call(path);
      expect(response.status).toBe(401);
      expect(assetFetch).not.toHaveBeenCalled();
      expect(response.headers.get("content-security-policy")).toContain("default-src 'none'");
      expect(response.headers.get("cache-control")).toBe("no-store");
    },
  );

  it.each(["POST", "PUT", "PATCH", "DELETE", "OPTIONS", "HEAD"])("refuses %s", async (method) => {
    expect((await call("/api/session", { method })).status).toBe(401);
  });

  it("does not accept the Access cookie in place of the header", async () => {
    expect((await call("/api/session", { headers: { cookie: `CF_Authorization=${await token()}` } })).status).toBe(401);
  });

  it("does not trust a plain email header", async () => {
    expect((await call("/api/session", { headers: { "cf-access-authenticated-user-email": OWNER } })).status).toBe(401);
  });
});

describe("missing or wrong settings", () => {
  it.each(["OWNER_EMAIL", "ACCESS_TEAM_DOMAIN", "ACCESS_AUD"] as const)("refuses a valid token when %s is missing", async (name) => {
    const response = await call("/api/session", { ...withToken(await token()), env: without(name) });
    expect(response.status).toBe(503);
    const text = await response.text();
    expect(apiErrorSchema.parse(JSON.parse(text)).error.code).toBe("sign_in_not_configured");
    expect(text).not.toContain(name);
  });

  it.each([
    ["ACCESS_TEAM_DOMAIN", "http://test-team.cloudflareaccess.com"],
    ["ACCESS_TEAM_DOMAIN", "https://evil.example"],
    ["ACCESS_TEAM_DOMAIN", "https://evil.example/.cloudflareaccess.com"],
    ["ACCESS_TEAM_DOMAIN", "https://test-team.cloudflareaccess.com.evil.example"],
    ["ACCESS_AUD", ""],
    ["ACCESS_AUD", "not-an-audience-tag"],
    ["OWNER_EMAIL", ""],
    ["OWNER_EMAIL", "*"],
  ])("refuses everything when %s is %j", async (name, value) => {
    const fetchSpy = vi.mocked(fetch);
    fetchSpy.mockClear();
    const response = await call("/", { ...withToken(await token()), env: { ...configured, [name]: value } });
    expect(response.status).toBe(503);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(assetFetch).not.toHaveBeenCalled();
  });
});

describe("tokens", () => {
  it("accepts the owner", async () => {
    const response = await call("/api/session", withToken(await token()));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ email: OWNER, signInMethod: "cloudflare_access" });
  });

  it("compares the owner's email without regard to case", async () => {
    expect((await call("/api/session", withToken(await token({ claims: { email: "Owner@Example.com" } })))).status).toBe(200);
  });

  it("refuses another signed-in person", async () => {
    expect((await call("/api/session", withToken(await token({ claims: { email: "other@example.com" } })))).status).toBe(403);
  });

  it("refuses an expired token", async () => {
    expect((await call("/api/session", withToken(await token({ expiresIn: -60 })))).status).toBe(401);
  });

  it("refuses a token for another Access application", async () => {
    expect((await call("/api/session", withToken(await token({ audience: "b".repeat(64) })))).status).toBe(401);
  });

  it("refuses a token from another team", async () => {
    expect((await call("/api/session", withToken(await token({ issuer: "https://other.cloudflareaccess.com" })))).status).toBe(401);
  });

  it("refuses a token signed with another key", async () => {
    const { privateKey } = await generateKeyPair("RS256");
    expect((await call("/api/session", withToken(await token({ key: privateKey })))).status).toBe(401);
  });

  it("refuses an unsigned token", async () => {
    const jwt = new UnsecuredJWT({ type: "app", email: OWNER }).setIssuer(TEAM).setAudience(AUDIENCE).setIssuedAt().setExpirationTime("5m").encode();
    expect((await call("/api/session", withToken(jwt))).status).toBe(401);
  });

  it("refuses a token that uses the public key as a shared secret", async () => {
    const jwt = await new SignJWT({ type: "app", email: OWNER })
      .setProtectedHeader({ alg: "HS256", kid: "test-key" })
      .setIssuer(TEAM).setAudience(AUDIENCE).setIssuedAt().setExpirationTime("5m")
      .sign(new TextEncoder().encode(publicJwk.n));
    expect((await call("/api/session", withToken(jwt))).status).toBe(401);
  });

  it("refuses a service token, which has no email", async () => {
    expect((await call("/api/session", withToken(await token({ claims: { email: undefined, common_name: "robot.access" } })))).status).toBe(401);
  });

  it("refuses a global session token", async () => {
    expect((await call("/api/session", withToken(await token({ claims: { type: "org" } })))).status).toBe(401);
  });

  it.each(["", "garbage", "a.b.c"])("refuses malformed token %j", async (jwt) => {
    expect((await call("/api/session", withToken(jwt))).status).toBe(401);
  });
});

describe("signing keys", () => {
  it("fetches the keys once for many requests", async () => {
    const jwt = await token();
    await call("/api/session", withToken(jwt));
    await call("/api/session", withToken(jwt));
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["an error status", () => new Response("bad gateway", { status: 502 })],
    ["something other than keys", () => Response.json({ nope: true })],
    ["a network failure", () => { throw new TypeError("network"); }],
  ])("refuses the request when Cloudflare answers with %s", async (_name, respond) => {
    vi.restoreAllMocks();
    vi.spyOn(console, "warn").mockReturnValue();
    vi.spyOn(console, "log").mockReturnValue();
    serveSigningKeys(respond);
    const response = await call("/", withToken(await token()));
    expect(response.status).toBe(503);
    expect(assetFetch).not.toHaveBeenCalled();
  });
});

// Vitest runs with import.meta.env.DEV = true, so these cover the rules inside the
// bypass. The build check and the e2e tests cover its absence from production.
describe("local development sign-in", () => {
  const local = { ...without("ACCESS_AUD"), DEV_USER_EMAIL: "Dev@Example.com" };

  it("works on localhost when an email is set", async () => {
    const response = await call("/api/session", { env: local, origin: "http://localhost:5173" });
    expect(await response.json()).toEqual({ email: "dev@example.com", signInMethod: "local_development" });
  });

  it("does nothing on any other host", async () => {
    expect((await call("/api/session", { env: local })).status).toBe(503);
    expect((await call("/api/session", { env: local, origin: "http://localhost.evil.example" })).status).toBe(503);
  });

  it("does nothing when no email is set", async () => {
    expect((await call("/api/session", { env: without("ACCESS_AUD"), origin: "http://localhost:5173" })).status).toBe(503);
  });
});

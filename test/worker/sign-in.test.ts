import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { apiErrorSchema } from "../../src/shared/api";
import type { Env } from "../../src/worker/env";
import { addSession, assetFetch, ATTEMPT, call, CLIENT_ID, CLIENT_SECRET, configured, ORIGIN, OWNER_ID, SESSION, sha256 } from "./helpers";

const withSession = (token: string) => ({ headers: { cookie: `${SESSION}=${token}` } });
const without = (name: keyof Env): Env => {
  const copy = { ...configured };
  Reflect.deleteProperty(copy, name);
  return copy;
};
const sessionCount = () => env.DB.prepare("SELECT count(*) AS n FROM sessions").first("n");
const SETTINGS = ["GITHUB_CLIENT_ID", "GITHUB_CLIENT_SECRET", "GITHUB_OWNER_ID"] as const;

let logged: string[];

beforeEach(async () => {
  await env.DB.prepare("DELETE FROM sessions").run();
  assetFetch.mockClear();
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

describe("signed-out requests", () => {
  it.each(["/", "/system", "/index.html", "/theme.js", "/assets/app-abc123.js", "/api", "/api/session", "/api/system", "/api/unknown", "//api/session", "/auth", "/auth/", "/auth/unknown", "/auth/start/x", "/auth/../api/session"])(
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
    expect((await call("/api/sign-out", { method })).status).toBe(401);
  });

  it("offers a browser the sign-in page, still as a 401", async () => {
    const response = await call("/system", { headers: { accept: "text/html,*/*" } });
    expect(response.status).toBe(401);
    const page = await response.text();
    expect(page).toContain('href="/auth/start"');
    expect(page).not.toContain("<script");
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("does not read the database for visitors without a well-formed cookie", async () => {
    const prepare = vi.fn();
    const watched = { ...configured, DB: { prepare } as unknown as D1Database };
    for (const cookie of ["", `${SESSION}=`, `${SESSION}=garbage`, `${SESSION}=${"a".repeat(44)}`, `darshan-session=${"a".repeat(43)}`]) {
      expect((await call("/api/session", { env: watched, headers: { cookie } })).status).toBe(401);
    }
    expect(prepare).not.toHaveBeenCalled();
  });

  it("does not trust identity headers", async () => {
    expect((await call("/api/session", { headers: { "cf-access-authenticated-user-email": "owner@example.com", "x-user-id": String(OWNER_ID) } })).status).toBe(401);
  });
});

describe("missing or wrong settings", () => {
  it.each(SETTINGS)("refuses a valid session when %s is missing", async (name) => {
    const response = await call("/api/session", { ...withSession(await addSession()), env: without(name) });
    expect(response.status).toBe(503);
    const text = await response.text();
    expect(apiErrorSchema.parse(JSON.parse(text)).error.code).toBe("sign_in_not_configured");
    expect(text).not.toContain(name);
  });

  it.each(SETTINGS)("does not start or finish a sign-in when %s is missing", async (name) => {
    for (const path of ["/auth/start", "/auth/callback?code=x&state=y"]) {
      const response = await call(path, { env: without(name) });
      expect(response.status).toBe(503);
      expect(response.headers.get("set-cookie")).toBeNull();
      expect(await response.text()).not.toContain('href="/auth/start"');
    }
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([
    ["GITHUB_OWNER_ID", ""],
    ["GITHUB_OWNER_ID", "0"],
    ["GITHUB_OWNER_ID", "-1"],
    ["GITHUB_OWNER_ID", "1001.5"],
    ["GITHUB_OWNER_ID", "1e3"],
    ["GITHUB_OWNER_ID", "octocat"],
    ["GITHUB_OWNER_ID", "9".repeat(20)],
    ["GITHUB_CLIENT_ID", ""],
    ["GITHUB_CLIENT_ID", "has spaces in it"],
    ["GITHUB_CLIENT_SECRET", ""],
    ["GITHUB_CLIENT_SECRET", "short"],
  ])("refuses everything when %s is %j", async (name, value) => {
    const response = await call("/", { ...withSession(await addSession()), env: { ...configured, [name]: value } });
    expect(response.status).toBe(503);
    expect(assetFetch).not.toHaveBeenCalled();
  });
});

describe("sessions", () => {
  it("accepts the owner", async () => {
    const response = await call("/api/session", withSession(await addSession()));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ login: "owner", signInMethod: "github" });
  });

  it("refuses an expired session", async () => {
    expect((await call("/api/session", withSession(await addSession({ expiresIn: -1 })))).status).toBe(401);
  });

  it("refuses a well-formed token that was never issued", async () => {
    expect((await call("/api/session", withSession("a".repeat(43)))).status).toBe(401);
  });

  it("refuses the stored hash used as a token", async () => {
    const hash = await sha256(await addSession());
    expect((await call("/api/session", withSession(hash.hex))).status).toBe(401);
    expect((await call("/api/session", withSession(hash.base64url))).status).toBe(401);
  });

  it("refuses a session for anyone but the owner, including a former owner", async () => {
    expect((await call("/api/session", withSession(await addSession({ userId: 2002 })))).status).toBe(403);
    const moved = { ...configured, GITHUB_OWNER_ID: "2002" };
    expect((await call("/api/session", { ...withSession(await addSession()), env: moved })).status).toBe(403);
  });

  it("refuses everything when the database cannot be read", async () => {
    const broken = { ...configured, DB: { prepare: () => { throw new Error("D1_ERROR secret detail"); } } as unknown as D1Database };
    const response = await call("/", { ...withSession(await addSession()), env: broken });
    expect(response.status).toBe(503);
    expect(assetFetch).not.toHaveBeenCalled();
    expect(logged.join()).not.toContain("secret detail");
  });
});

describe("signing out", () => {
  it("deletes the session, so a copied cookie stops working", async () => {
    const token = await addSession();
    const other = await addSession();
    const response = await call("/api/sign-out", { method: "POST", headers: { cookie: `${SESSION}=${token}`, origin: ORIGIN } });
    expect(response.status).toBe(204);
    expect(response.headers.get("set-cookie")).toMatch(new RegExp(`^${SESSION}=;.*Max-Age=0`));
    expect((await call("/api/session", withSession(token))).status).toBe(401);
    expect((await call("/api/session", withSession(other))).status).toBe(200);
  });

  it("cannot be triggered by another site or a link", async () => {
    const token = await addSession();
    const cookie = `${SESSION}=${token}`;
    expect((await call("/api/sign-out", { method: "POST", headers: { cookie, origin: "https://evil.example" } })).status).toBe(403);
    expect((await call("/api/sign-out", { headers: { cookie } })).status).toBe(404);
    expect((await call("/api/session", withSession(token))).status).toBe(200);
  });
});

describe("signing in with GitHub", () => {
  const TOKEN_URL = "https://github.com/login/oauth/access_token";
  const USER_URL = "https://api.github.com/user";
  const REVOKE_URL = `https://api.github.com/applications/${CLIENT_ID}/token`;
  const ACCESS_TOKEN = "gho_test_access_token";

  type Answer = () => Response | Promise<Response>;
  let requests: { url: string; method: string; headers: Headers; body: string }[];

  /** Stands in for GitHub. Response shapes are from its documentation. */
  const github = ({ token, user, revoke }: { token?: Answer; user?: Answer; revoke?: Answer } = {}) => {
    requests = [];
    vi.mocked(fetch).mockImplementation(async (input, init) => {
      const request = new Request(input, init);
      requests.push({ url: request.url, method: request.method, headers: request.headers, body: await request.text() });
      expect(request.redirect).toBe("manual");
      if (request.url === TOKEN_URL) return (token ?? (() => Response.json({ access_token: ACCESS_TOKEN, scope: "", token_type: "bearer" })))();
      if (request.url === USER_URL) return (user ?? (() => Response.json({ id: OWNER_ID, login: "octo-owner", email: null })))();
      if (request.url === REVOKE_URL) return (revoke ?? (() => new Response(null, { status: 204 })))();
      throw new Error(`unexpected outbound request: ${request.url}`);
    });
  };

  const cookieFrom = (response: Response, name: string) =>
    response.headers.getSetCookie().map((line) => new RegExp(`^${name}=([^;]*)`).exec(line)?.[1]).find((value) => value !== undefined);

  const start = async () => {
    const response = await call("/auth/start");
    const location = new URL(response.headers.get("location") ?? "");
    return { response, location, state: location.searchParams.get("state") ?? "", attempt: cookieFrom(response, ATTEMPT) ?? "" };
  };
  const callback = (query: Record<string, string>, attempt: string, init: { env?: Env; cookie?: string } = {}) =>
    call(`/auth/callback?${new URLSearchParams(query).toString()}`, {
      ...(init.env ? { env: init.env } : {}),
      headers: { cookie: `${ATTEMPT}=${attempt}${init.cookie ? `; ${init.cookie}` : ""}`, "sec-fetch-site": "cross-site" },
    });
  const signIn = async (init: { env?: Env; cookie?: string } = {}) => {
    const { state, attempt } = await start();
    return callback({ code: "good-code", state }, attempt, init);
  };

  beforeEach(() => {
    github();
  });

  it("sends the browser to GitHub with state, PKCE and no scope", async () => {
    const { response, location, attempt } = await start();
    expect(response.status).toBe(302);
    expect(location.origin + location.pathname).toBe("https://github.com/login/oauth/authorize");
    const [state, verifier] = attempt.split(".");
    expect(Object.fromEntries(location.searchParams)).toEqual({
      client_id: CLIENT_ID,
      redirect_uri: `${ORIGIN}/auth/callback`,
      state,
      code_challenge: (await sha256(verifier ?? "")).base64url,
      code_challenge_method: "S256",
      allow_signup: "false",
    });
    expect(location.href).not.toContain(verifier);
    expect(location.href).not.toContain(CLIENT_SECRET);
    expect(response.headers.get("set-cookie")).toMatch(/Max-Age=600; Path=\/; HttpOnly; Secure; SameSite=Lax$/);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect((await start()).attempt).not.toBe(attempt);
  });

  it("signs the owner in", async () => {
    const { state, attempt } = await start();
    const response = await callback({ code: "good-code", state }, attempt);
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe("/");

    const line = response.headers.getSetCookie().find((cookie) => cookie.startsWith(`${SESSION}=`));
    expect(line).toMatch(/Max-Age=604800; Path=\/; HttpOnly; Secure; SameSite=Lax$/);
    expect(cookieFrom(response, ATTEMPT)).toBe("");

    const token = cookieFrom(response, SESSION) ?? "";
    expect(await (await call("/api/session", withSession(token))).json()).toEqual({ login: "octo-owner", signInMethod: "github" });

    const exchange = requests.find((request) => request.url === TOKEN_URL);
    expect(Object.fromEntries(new URLSearchParams(exchange?.body))).toEqual({
      client_id: CLIENT_ID,
      client_secret: CLIENT_SECRET,
      code: "good-code",
      code_verifier: attempt.split(".")[1],
      redirect_uri: `${ORIGIN}/auth/callback`,
    });
  });

  it("stores only a hash of the session, with a fixed end", async () => {
    const token = cookieFrom(await signIn(), SESSION) ?? "";
    const row = await env.DB.prepare("SELECT * FROM sessions").first<Record<string, string>>();
    expect(row).toMatchObject({ token_hash: (await sha256(token)).hex, user_id: OWNER_ID });
    expect(Date.parse(row?.expires_at ?? "") - Date.parse(row?.created_at ?? "")).toBe(7 * 86_400_000);
    expect(JSON.stringify(row)).not.toContain(token);
    expect(JSON.stringify(row)).not.toContain(ACCESS_TOKEN);
  });

  it("replaces the previous session and clears expired ones", async () => {
    const previous = await addSession();
    await addSession({ expiresIn: -1 });
    await signIn({ cookie: `${SESSION}=${previous}` });
    expect(await sessionCount()).toBe(1);
    expect((await call("/api/session", withSession(previous))).status).toBe(401);
  });

  it("revokes GitHub's token once the user is known, for the owner and for strangers", async () => {
    for (const id of [OWNER_ID, 2002]) {
      github({ user: () => Response.json({ id, login: "someone" }) });
      await signIn();
      const revoke = requests.find((request) => request.url === REVOKE_URL);
      expect(revoke?.method).toBe("DELETE");
      expect(revoke?.headers.get("authorization")).toBe(`Basic ${btoa(`${CLIENT_ID}:${CLIENT_SECRET}`)}`);
      expect(JSON.parse(revoke?.body ?? "")).toEqual({ access_token: ACCESS_TOKEN });
    }
  });

  it("still signs in when the token cannot be revoked", async () => {
    github({ revoke: () => new Response(null, { status: 500 }) });
    expect((await signIn()).status).toBe(302);
    expect(logged.join()).toContain("token_not_revoked");
  });

  it("refuses another GitHub user, even one with the owner's username", async () => {
    github({ user: () => Response.json({ id: 2002, login: "octo-owner" }) });
    const response = await signIn();
    expect(response.status).toBe(403);
    expect(cookieFrom(response, SESSION)).toBeUndefined();
    expect(await sessionCount()).toBe(0);
  });

  it("refuses a callback that was not started in this browser", async () => {
    const { state, attempt } = await start();
    const other = await start();
    const attempts: [Record<string, string>, string][] = [
      [{ code: "good-code", state }, ""],
      [{ code: "good-code", state }, other.attempt],
      [{ code: "good-code" }, attempt],
      [{ code: "good-code", state: "" }, "."],
      [{ code: "good-code", state: "undefined" }, "undefined.undefined"],
      [{ code: "good-code", state }, state],
    ];
    for (const [query, cookie] of attempts) expect((await callback(query, cookie)).status).toBe(400);
    expect(fetch).not.toHaveBeenCalled();
    expect(await sessionCount()).toBe(0);
  });

  it("says so when sign-in is cancelled at GitHub", async () => {
    const { state, attempt } = await start();
    const response = await callback({ error: "access_denied", error_description: "<b>hostile</b>", state }, attempt);
    expect(response.status).toBe(401);
    const page = await response.text();
    expect(page).toContain("cancelled");
    expect(page).not.toContain("hostile");
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each<[string, Parameters<typeof github>[0], number]>([
    ["an expired code", { token: () => Response.json({ error: "bad_verification_code", error_description: "x" }) }, 401],
    ["wrong credentials", { token: () => Response.json({ error: "incorrect_client_credentials" }) }, 503],
    ["a hostile error", { token: () => Response.json({ error: "<script>PRIVATE" }) }, 503],
    ["a token error status", { token: () => new Response("PRIVATE", { status: 502 }) }, 503],
    ["a redirect instead of a token", { token: () => new Response(null, { status: 302, headers: { location: "https://evil.example" } }) }, 503],
    ["a token answer without a token", { token: () => Response.json({ token_type: "bearer" }) }, 503],
    ["a token network failure", { token: () => Promise.reject(new TypeError("PRIVATE")) }, 503],
    ["a user error status", { user: () => Response.json({ id: OWNER_ID, login: "x" }, { status: 401 }) }, 503],
    ["a user id that is text", { user: () => Response.json({ id: String(OWNER_ID), login: "x" }) }, 503],
    ["a user network failure", { user: () => Promise.reject(new TypeError("PRIVATE")) }, 503],
  ])("refuses sign-in after %s", async (_name, answers, status) => {
    github(answers);
    const response = await signIn();
    expect(response.status).toBe(status);
    expect(cookieFrom(response, SESSION)).toBeUndefined();
    expect(await sessionCount()).toBe(0);
    expect((await response.text()) + logged.join()).not.toContain("PRIVATE");
  });

  it("refuses sign-in when the session cannot be saved", async () => {
    const broken = { ...configured, DB: { prepare: () => { throw new Error("D1_ERROR"); } } as unknown as D1Database };
    const response = await signIn({ env: broken });
    expect(response.status).toBe(503);
    expect(cookieFrom(response, SESSION)).toBeUndefined();
  });

  it("writes no code, state, token or secret to the logs", async () => {
    const { state, attempt } = await start();
    const response = await callback({ code: "good-code", state }, attempt);
    await callback({ code: "good-code", state }, "");
    const lines = logged.join();
    for (const secret of ["good-code", state, attempt, ACCESS_TOKEN, CLIENT_SECRET, cookieFrom(response, SESSION) ?? "missing"]) {
      expect(lines).not.toContain(secret);
    }
  });
});

// Vitest runs with import.meta.env.DEV = true, so these cover the rules inside the
// bypass. The build check and the e2e tests cover its absence from production.
describe("local development sign-in", () => {
  const local = { ...without("GITHUB_CLIENT_ID"), DEV_USER_ID: "7" };

  it("works on localhost when a user id is set", async () => {
    const response = await call("/api/session", { env: local, origin: "http://localhost:5173" });
    expect(await response.json()).toEqual({ login: "local-user", signInMethod: "local_development" });
  });

  it("does nothing on any other host", async () => {
    expect((await call("/api/session", { env: local })).status).toBe(503);
    expect((await call("/api/session", { env: local, origin: "http://localhost.evil.example" })).status).toBe(503);
  });

  it("does nothing when no user id is set", async () => {
    expect((await call("/api/session", { env: without("GITHUB_CLIENT_ID"), origin: "http://localhost:5173" })).status).toBe(503);
  });
});

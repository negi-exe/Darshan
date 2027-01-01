import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { apiErrorSchema, sessionSchema } from "../../src/shared/api";
import { madePassSchema, passesSchema } from "../../src/shared/guests";
import { githubUserId } from "../../src/worker/auth/config";
import { GUEST_IDS_FROM, newCode, readCode } from "../../src/worker/auth/guest";
import { app } from "../../src/worker/app";
import { call, callAsOwner, configured, ORIGIN, SESSION, sha256 } from "./helpers";

const post = (body: unknown) => ({ method: "POST", headers: { origin: ORIGIN, "content-type": "application/json" }, body: JSON.stringify(body) });
const make = async (name: string, days = 30) => madePassSchema.parse(await (await callAsOwner("/api/guests", post({ name, days }))).json());
const enter = (name: string, code: string, headers: Record<string, string> = { "sec-fetch-site": "same-origin", origin: "null" }, requestEnv = configured) =>
  call("/auth/guest", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", ...headers }, body: new URLSearchParams({ name, code }).toString(), env: requestEnv });
const cookieOf = (response: Response) => new RegExp(`${SESSION}=([^;]+)`).exec(response.headers.get("set-cookie") ?? "")?.[1] ?? "";
const as = (session: string, path: string, init: RequestInit<IncomingRequestCfProperties> = {}) => {
  const headers = new Headers(init.headers);
  headers.set("cookie", `${SESSION}=${session}`);
  return call(path, { ...init, headers });
};
const guest = async (name = "visitor") => cookieOf(await enter(name, (await make(name)).code));

beforeEach(async () => {
  vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(Response.json({ features: [] }))));
  await env.DB.batch(["guest_passes", "sessions", "user_rate_limits"].map((table) => env.DB.prepare(`DELETE FROM ${table}`)));
});

describe("making passes", () => {
  it("shows the code once and stores only its hash", async () => {
    const { code, passes } = await make("Visitor");
    expect(code).toMatch(/^[0-9a-z]{5}(-[0-9a-z]{5}){3}$/);
    expect(passes).toMatchObject([{ name: "visitor", lastSignInAt: null }]);
    const stored = JSON.stringify((await env.DB.prepare("SELECT * FROM guest_passes").all()).results);
    expect(stored).toContain((await sha256(code.replaceAll("-", ""))).hex);
    expect(stored).not.toContain(code);
    expect(await (await callAsOwner("/api/guests")).text()).not.toContain(code);
  });

  it("refuses odd ids, a second pass for one id, other lengths and an eleventh pass", async () => {
    for (const body of [{ name: "a", days: 30 }, { name: "a b", days: 30 }, { name: "<b>", days: 30 }, { name: "fine", days: 9_999 }, {}]) expect((await callAsOwner("/api/guests", post(body))).status).toBe(400);
    for (let n = 0; n < 10; n++) await make(`guest${n}`);
    expect((await callAsOwner("/api/guests", post({ name: "GUEST1", days: 7 }))).status).toBe(409);
    expect((await callAsOwner("/api/guests", post({ name: "eleventh", days: 7 }))).status).toBe(409);
  });

  it("makes different codes, and forgives how they are typed", () => {
    expect(new Set(Array.from({ length: 200 }, newCode)).size).toBe(200);
    expect(readCode(" ABCDE-FGH1K 0MNPQ-RSTVW ")).toBe("abcdefgh1k0mnpqrstvw");
    expect(readCode("abcde-fghLk-Omnpq-rstvw")).toBe("abcdefgh1k0mnpqrstvw");
    for (const wrong of ["", "abc", "abcde-fgh1k-0mnpq-rstvu", "a".repeat(61), undefined, 5]) expect(readCode(wrong)).toBeNull();
  });
});

describe("signing in as a guest", () => {
  it("needs the right id and the right code together", async () => {
    const [one, two] = [await make("one"), await make("two")];
    for (const [name, code] of [["one", two.code], ["one", newCode()], ["three", one.code], ["one", ""], ["", one.code], ["one' OR 1=1 --", one.code]] as const) {
      const response = await enter(name, code);
      expect(response.status, name).toBe(401);
      expect(response.headers.get("set-cookie")).toBeNull();
      expect(await response.text()).toContain("do not match a guest pass");
    }
    const response = await enter("One", one.code.toUpperCase());
    expect([response.status, response.headers.get("location")]).toEqual([303, "/"]);
    expect(response.headers.get("set-cookie")).toMatch(/HttpOnly.*Secure|Secure.*HttpOnly/);
    const session = await as(cookieOf(response), "/api/session");
    expect(sessionSchema.parse(await session.json())).toEqual({ login: "one", signInMethod: "guest" });
    expect(passesSchema.parse(await (await callAsOwner("/api/guests")).json()).passes[0]?.lastSignInAt).not.toBeNull();
  });

  it("refuses a form from another site, nonsense without a read, and everything when a setting is missing", async () => {
    const { code } = await make("visitor");
    const fresh = { "sec-fetch-site": "same-origin" };
    for (const headers of [{ "sec-fetch-site": "cross-site", origin: "https://evil.example" }, { "sec-fetch-site": "same-site" }, { origin: ORIGIN }]) expect((await enter("visitor", code, headers)).status).toBe(403);
    const prepare = vi.fn();
    expect((await enter("visitor", "guess", fresh, { ...configured, DB: { prepare } as unknown as D1Database })).status).toBe(401);
    expect(prepare).not.toHaveBeenCalled();
    expect((await enter("visitor", code, fresh, { ...configured, GITHUB_OWNER_ID: "" })).status).toBe(503);
  });

  it("writes neither the id nor the code to the logs", async () => {
    const logs = [vi.spyOn(console, "log"), vi.spyOn(console, "warn"), vi.spyOn(console, "error")];
    const { code } = await make("visitor");
    await enter("visitor", code);
    await enter("visitor", newCode());
    const text = JSON.stringify(logs.map((log) => log.mock.calls));
    expect(text).not.toContain("visitor");
    expect(text).not.toContain(code);
  });
});

describe("what a guest can reach", () => {
  it("can use the pages, feeds and lookups", async () => {
    const session = await guest();
    for (const path of ["/", "/theme.js", "/api/session", "/api/sources", "/api/map/quakes-week"]) expect((await as(session, path)).status, path).toBe(200);
    // Reaching the route is enough: the empty body is what is wrong.
    expect((await as(session, "/api/lookup/dns", post({}))).status).toBe(400);
  });

  it("does not see sources whose terms allow use by one person", async () => {
    const session = await guest();
    const list = await (await as(session, "/api/sources")).json<{ sources: { id: string }[] }>();
    const ids = list.sources.map(({ id }) => id);
    expect(ids).toContain("dns");
    const owners = ["urlscan", "urlhaus", "threatfox", "greynoise"];
    expect(ids.filter((id) => owners.includes(id))).toEqual([]);
    for (const id of owners) expect((await as(session, `/api/lookup/${id}`, post({ indicator: { type: "ip", value: "8.8.8.8" } }))).status, id).toBe(404);
  });

  it("cannot reach anything of the owner's, however the address is written", async () => {
    const session = await guest();
    const refused: [string, string][] = [
      ["GET", "/api/alerts"], ["POST", "/api/alerts"], ["POST", "/api/alerts/seen"], ["GET", "/api/headlines"], ["POST", "/api/headlines"], ["POST", "/api/headlines/search"],
      ["GET", "/api/briefing"], ["POST", "/api/briefing"], ["GET", "/api/system"], ["GET", "/api/guests"], ["POST", "/api/guests"], ["POST", "/api/guests/1/end"],
      ["GET", "/api/%67uests"], ["GET", "/%61pi/guests"], ["GET", "/api/map/../guests"], ["HEAD", "/api/guests"], ["GET", "/api/something-new"], ["GET", "/api/map/youtube-short?country=US"],
    ];
    for (const [method, path] of refused) expect((await as(session, path, method === "POST" ? post({}) : { method })).status, `${method} ${path}`).toBe(403);
    expect(apiErrorSchema.parse(await (await as(session, "/api/guests")).json()).error.code).toBe("owner_only");
  });

  it("refuses every route of the app that is not on the guest list", async () => {
    const session = await guest();
    const open = new Set(["GET /api/session", "GET /api/sources", "GET /api/map/:feed", "POST /api/sign-out", "POST /api/lookup/:source", "POST /api/search/:source"]);
    const routes = [...new Set(app.routes.filter(({ method, path }) => method !== "ALL" && path.startsWith("/api/")).map(({ method, path }) => `${method} ${path}`))];
    expect(routes.length).toBeGreaterThan(12);
    for (const route of routes.filter((name) => !open.has(name))) {
      const [method = "", path = ""] = route.split(" ");
      expect((await as(session, path.replace(/:\w+/g, "1"), method === "POST" ? post({}) : { method })).status, route).toBe(403);
    }
  });

  it("never shares the owner's number", () => {
    expect(githubUserId.safeParse(String(GUEST_IDS_FROM + 1)).success).toBe(false);
    expect(Number.isSafeInteger(GUEST_IDS_FROM + 1_000_000)).toBe(true);
  });
});

describe("the end of a pass", () => {
  it("signs the guest out at once, and leaves others alone", async () => {
    const [one, two] = [await guest("one"), await guest("two")];
    const { passes } = passesSchema.parse(await (await callAsOwner("/api/guests")).json());
    expect((await callAsOwner(`/api/guests/${passes[0]?.id ?? 0}/end`, post({}))).status).toBe(204);
    expect([(await as(one, "/api/session")).status, (await as(two, "/api/session")).status]).toEqual([401, 200]);
    expect(await env.DB.prepare("SELECT count(*) AS n FROM guest_sessions").first("n")).toBe(1);
    expect((await callAsOwner("/api/guests/abc/end", post({}))).status).toBe(404);
  });

  it("comes by itself on its date, for sessions and for new sign-ins", async () => {
    const { code } = await make("visitor");
    const session = cookieOf(await enter("visitor", code));
    await env.DB.prepare("UPDATE guest_passes SET created_at = '2020-01-01', expires_at = '2020-01-02'").run();
    expect((await as(session, "/api/session")).status).toBe(401);
    expect((await enter("visitor", code)).status).toBe(401);
    expect((await make("visitor")).passes).toHaveLength(1);
  });

  it("deletes the session when the guest signs out", async () => {
    const session = await guest();
    expect((await as(session, "/api/sign-out", post({}))).status).toBe(204);
    expect((await as(session, "/api/session")).status).toBe(401);
  });
});

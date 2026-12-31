import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import type { AppEnv } from "../app";
import { notOwner, readConfig, unavailable, type Refusal } from "./config";
import { authorizeUrl, exchangeCode, fetchUser, revokeToken } from "./github";
import { findPass } from "./guest";
import { SIGN_IN_CSS, signInPage } from "./page";
import { base64Url, isToken, randomToken, sha256 } from "./random";
import { startGuestSession, startSession } from "./session";

// Holds the state and PKCE verifier between leaving for GitHub and coming back. It is a
// cookie, not a database row, so strangers cannot use up the daily write allowance.
export const ATTEMPT_COOKIE = "__Host-darshan-sign-in";
const ATTEMPT_COOKIE_OPTIONS = { path: "/", secure: true, httpOnly: true, sameSite: "Lax" } as const;
const ATTEMPT_SECONDS = 10 * 60; // GitHub's codes last 10 minutes.

/** The only routes that work without a session. Add nothing here that reveals or changes data. */
export const publicSignInRoutes = new Hono<AppEnv>();

publicSignInRoutes.get("/sign-in.css", (c) => c.body(SIGN_IN_CSS, 200, { "Content-Type": "text/css; charset=utf-8" }));

publicSignInRoutes.get("/start", async (c) => {
  const settings = readConfig(c.env);
  if (!settings.ok) return refusePage(c, settings);
  const state = randomToken();
  const codeVerifier = randomToken();
  setCookie(c, ATTEMPT_COOKIE, `${state}.${codeVerifier}`, { ...ATTEMPT_COOKIE_OPTIONS, maxAge: ATTEMPT_SECONDS });
  return c.redirect(authorizeUrl(settings.config, callbackUrl(c), state, base64Url(await sha256(codeVerifier))));
});

publicSignInRoutes.get("/callback", async (c) => {
  const settings = readConfig(c.env);
  if (!settings.ok) return refusePage(c, settings);
  const { config } = settings;

  const [state, codeVerifier] = (getCookie(c, ATTEMPT_COOKIE) ?? "").split(".");
  // One attempt, one try.
  deleteCookie(c, ATTEMPT_COOKIE, ATTEMPT_COOKIE_OPTIONS);
  if (!isToken(state) || !isToken(codeVerifier) || c.req.query("state") !== state) {
    return refusePage(c, {
      ok: false,
      status: 400,
      code: "sign_in_mismatch",
      message: "That sign-in attempt expired or was not started here. Sign in again.",
      logReason: "state missing or does not match",
    });
  }

  if (c.req.query("error") === "access_denied") {
    return refusePage(c, {
      ok: false,
      status: 401,
      code: "sign_in_cancelled",
      message: "Sign-in was cancelled at GitHub.",
      logReason: "cancelled at GitHub",
    });
  }
  const code = c.req.query("code");
  if (!code) return refusePage(c, unavailable("GitHub returned without a code"));

  const exchange = await exchangeCode(config, { code, codeVerifier, redirectUri: callbackUrl(c) });
  if (!exchange.ok) return refusePage(c, exchange);
  const result = await fetchUser(exchange.accessToken);
  c.executionCtx.waitUntil(revokeToken(config, exchange.accessToken));
  if (!result.ok) return refusePage(c, result);
  if (result.user.id !== config.ownerId) return refusePage(c, notOwner());

  try {
    await startSession(c, result.user);
  } catch (error) {
    return refusePage(c, unavailable(`session could not be saved: ${error instanceof Error ? error.name : "unknown"}`));
  }
  return c.redirect("/");
});

const wrongPass: Refusal = {
  ok: false,
  status: 401,
  code: "wrong_guest_pass",
  // The same answer for a wrong id, a wrong code and a pass that has ended.
  message: "That id and code do not match a guest pass. Check both, or ask for a new pass.",
  logReason: "guest pass refused",
};
const elsewhere: Refusal = { ok: false, status: 403, code: "cross_origin", message: "This sign-in did not come from Darshan’s own page. Try again here.", logReason: "guest sign-in from another site" };

publicSignInRoutes.post("/guest", bodyLimit({ maxSize: 1_024, onError: (c) => refusePage(c as Context<AppEnv>, wrongPass) }), async (c) => {
  const settings = readConfig(c.env);
  if (!settings.ok) return refusePage(c, settings);
  // Not the usual check: with our no-referrer rule, browsers send "Origin: null" with a form.
  if (c.req.header("sec-fetch-site") !== "same-origin") return refusePage(c, elsewhere);
  const form: Record<string, unknown> = await c.req.parseBody().catch(() => ({}));
  try {
    const pass = await findPass(c.env.DB, form["name"], form["code"], new Date());
    if (!pass) return await refusePage(c, wrongPass);
    await startGuestSession(c, pass);
  } catch (error) {
    return refusePage(c, unavailable(`guest sign-in failed: ${error instanceof Error ? error.name : "unknown"}`));
  }
  return c.redirect("/", 303);
});

/** GitHub accepts only the callback registered for the app, so a forged Host header leads nowhere. */
function callbackUrl(c: Context<AppEnv>): string {
  return `${new URL(c.req.url).origin}/auth/callback`;
}

export function refusePage(c: Context<AppEnv>, refusal: Refusal) {
  console.warn(JSON.stringify({ event: "refused", requestId: c.var.requestId, status: refusal.status, reason: refusal.logReason }));
  return c.html(signInPage(refusal.message, refusal.code !== "sign_in_not_configured"), refusal.status);
}

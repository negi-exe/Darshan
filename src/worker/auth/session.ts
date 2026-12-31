import type { Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import type { AppEnv } from "../app";
import { notOwner, readConfig, unavailable, type AuthResult } from "./config";
import { hex, isToken, randomToken, sha256 } from "./random";

// The __Host- prefix makes browsers refuse the cookie unless it is Secure, for
// this exact host and for the whole site, so another site cannot plant one.
export const SESSION_COOKIE = "__Host-darshan-session";

/** Fixed length, not extended by use. After this the owner goes through GitHub again. */
export const SESSION_SECONDS = 7 * 24 * 60 * 60;

// Lax, not Strict: Strict would withhold the cookie on the redirect back from GitHub.
// Writes are protected by the same-origin check, not by this.
const COOKIE = { path: "/", secure: true, httpOnly: true, sameSite: "Lax" } as const;

/** Checks the session cookie. Anything other than a live session for the owner is refused. */
export async function verifySession(c: Context<AppEnv>): Promise<AuthResult> {
  const settings = readConfig(c.env);
  if (!settings.ok) return settings;

  // Checked before the database, so visitors without a cookie cost no reads.
  const token = getCookie(c, SESSION_COOKIE);
  if (!isToken(token)) return signedOut("no session cookie");

  let row: { user_id: number; login: string } | null;
  try {
    row = await c.env.DB.prepare("SELECT user_id, login FROM sessions WHERE token_hash = ? AND expires_at > ?")
      .bind(hex(await sha256(token)), new Date().toISOString())
      .first();
  } catch (error) {
    return unavailable(`session lookup failed: ${error instanceof Error ? error.name : "unknown"}`);
  }
  if (!row) return signedOut("session unknown or expired");
  // Checked on every request, so changing GITHUB_OWNER_ID ends the old owner's sessions.
  if (row.user_id !== settings.config.ownerId) return notOwner();
  return { ok: true, identity: { userId: row.user_id, login: row.login, signInMethod: "github" } };
}

export async function startSession(c: Context<AppEnv>, user: { id: number; login: string }): Promise<void> {
  const token = randomToken();
  const now = Date.now();
  const previous = getCookie(c, SESSION_COOKIE);
  await c.env.DB.batch([
    c.env.DB.prepare("DELETE FROM sessions WHERE expires_at <= ?").bind(new Date(now).toISOString()),
    c.env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(isToken(previous) ? hex(await sha256(previous)) : ""),
    c.env.DB.prepare("INSERT INTO sessions (token_hash, user_id, login, created_at, expires_at) VALUES (?, ?, ?, ?, ?)").bind(
      hex(await sha256(token)),
      user.id,
      user.login,
      new Date(now).toISOString(),
      new Date(now + SESSION_SECONDS * 1_000).toISOString(),
    ),
  ]);
  setCookie(c, SESSION_COOKIE, token, { ...COOKIE, maxAge: SESSION_SECONDS });
}

/** Deletes the session itself, so a copied cookie stops working too. */
export async function endSession(c: Context<AppEnv>): Promise<void> {
  const token = getCookie(c, SESSION_COOKIE);
  if (isToken(token)) {
    await c.env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(hex(await sha256(token))).run();
  }
  deleteCookie(c, SESSION_COOKIE, COOKIE);
}

function signedOut(logReason: string): AuthResult {
  return { ok: false, status: 401, code: "signed_out", message: "Sign in with GitHub to use Darshan.", logReason };
}

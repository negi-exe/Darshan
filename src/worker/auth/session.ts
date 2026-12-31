import type { Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import type { AppEnv } from "../app";
import { notOwner, readConfig, unavailable, type AuthResult } from "./config";
import { guestSession } from "./guest";
import { hex, isToken, randomToken, sha256 } from "./random";

// The __Host- prefix makes browsers refuse the cookie unless it is Secure, for
// this exact host and for the whole site, so another site cannot plant one.
export const SESSION_COOKIE = "__Host-darshan-session";

/** Fixed length, not extended by use. After this the owner goes through GitHub again. */
export const SESSION_SECONDS = 7 * 24 * 60 * 60;

// Lax, not Strict: Strict would withhold the cookie on the redirect back from GitHub.
// Writes are protected by the same-origin check, not by this.
const COOKIE = { path: "/", secure: true, httpOnly: true, sameSite: "Lax" } as const;

/** Checks the session cookie. Anything other than a live session for the owner or a guest is refused. */
export async function verifySession(c: Context<AppEnv>): Promise<AuthResult> {
  const settings = readConfig(c.env);
  if (!settings.ok) return settings;

  // Checked before the database, so visitors without a cookie cost no reads.
  const token = getCookie(c, SESSION_COOKIE);
  if (!isToken(token)) return signedOut("no session cookie");

  const tokenHash = hex(await sha256(token));
  const now = new Date().toISOString();
  let row: { user_id: number; login: string } | null;
  try {
    row = await c.env.DB.prepare("SELECT user_id, login FROM sessions WHERE token_hash = ? AND expires_at > ?")
      .bind(tokenHash, now)
      .first();
    if (!row) {
      const identity = await guestSession(c.env.DB, tokenHash, now);
      if (identity) return { ok: true, identity };
    }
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
  await c.env.DB.batch([
    c.env.DB.prepare("DELETE FROM sessions WHERE expires_at <= ?").bind(new Date(now).toISOString()),
    ...(await deletePrevious(c)),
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

/** Lasts as long as the owner's, but never longer than the pass. */
export async function startGuestSession(c: Context<AppEnv>, pass: { id: number; expiresAt: string }): Promise<void> {
  const token = randomToken();
  const now = Date.now();
  const seconds = Math.min(SESSION_SECONDS, Math.floor((Date.parse(pass.expiresAt) - now) / 1_000));
  const at = new Date(now).toISOString();
  await c.env.DB.batch([
    ...(await deletePrevious(c)),
    c.env.DB.prepare("INSERT INTO guest_sessions (token_hash, pass_id, created_at, expires_at) VALUES (?, ?, ?, ?)").bind(hex(await sha256(token)), pass.id, at, new Date(now + Math.max(1, seconds) * 1_000).toISOString()),
    c.env.DB.prepare("UPDATE guest_passes SET last_sign_in_at = ? WHERE id = ?").bind(at, pass.id),
  ]);
  setCookie(c, SESSION_COOKIE, token, { ...COOKIE, maxAge: Math.max(1, seconds) });
}

/** Ends whatever session this browser has, the owner's or a guest's. */
async function deletePrevious(c: Context<AppEnv>): Promise<D1PreparedStatement[]> {
  const token = getCookie(c, SESSION_COOKIE);
  if (!isToken(token)) return [];
  const hash = hex(await sha256(token));
  return [c.env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(hash), c.env.DB.prepare("DELETE FROM guest_sessions WHERE token_hash = ?").bind(hash)];
}

/** Deletes the session itself, so a copied cookie stops working too. */
export async function endSession(c: Context<AppEnv>): Promise<void> {
  const statements = await deletePrevious(c);
  if (statements.length > 0) await c.env.DB.batch(statements);
  deleteCookie(c, SESSION_COOKIE, COOKIE);
}

function signedOut(logReason: string): AuthResult {
  return { ok: false, status: 401, code: "signed_out", message: "Sign in to use Darshan.", logReason };
}

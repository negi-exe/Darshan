import type { AppEnv } from "../app";
import type { Context } from "hono";
import { guestName } from "../../shared/guests";
import type { Identity } from "./config";
import { hex, sha256 } from "./random";

/** 32 characters that are hard to mix up: no i, l, o or u. */
const ALPHABET = "0123456789abcdefghjkmnpqrstvwxyz";
const CODE = /^[0-9a-hjkmnp-tv-z]{20}$/;

/**
 * Guests need a number for the limits per person. It starts above anything GITHUB_OWNER_ID accepts,
 * so a guest can never share the owner's.
 */
export const GUEST_IDS_FROM = 2_000_000_000_000_000;

/** 100 random bits. Too many to guess, so wrong tries need no counting. */
export function newCode(): string {
  const letters = Array.from(crypto.getRandomValues(new Uint8Array(20)), (byte) => ALPHABET[byte & 31] ?? "").join("");
  return (letters.match(/.{5}/g) ?? []).join("-");
}

/** Forgives capitals, spaces, dashes and the letters people misread. Null when it cannot be a code. */
export function readCode(typed: unknown): string | null {
  if (typeof typed !== "string" || typed.length > 60) return null;
  const code = typed.toLowerCase().replace(/[\s-]/g, "").replace(/o/g, "0").replace(/[il]/g, "1");
  return CODE.test(code) ? code : null;
}
export const hashCode = async (code: string) => hex(await sha256(readCode(code) ?? ""));

export async function findPass(db: D1Database, typedName: unknown, typedCode: unknown, now: Date): Promise<{ id: number; expiresAt: string } | null> {
  const name = guestName.safeParse(typedName);
  const code = readCode(typedCode);
  // Checked before the database, so nonsense costs no reads.
  if (!name.success || !code) return null;
  return await db
    .prepare("SELECT id, expires_at AS expiresAt FROM guest_passes WHERE name = ? AND code_hash = ? AND expires_at > ?")
    .bind(name.data, await hashCode(code), now.toISOString())
    .first();
}

/** The pass is checked on every request, so ending it works at once. */
export async function guestSession(db: D1Database, tokenHash: string, now: string): Promise<Identity | null> {
  const row = await db
    .prepare("SELECT p.id, p.name FROM guest_sessions s JOIN guest_passes p ON p.id = s.pass_id WHERE s.token_hash = ? AND s.expires_at > ? AND p.expires_at > ?")
    .bind(tokenHash, now, now)
    .first<{ id: number; name: string }>();
  return row && { userId: GUEST_IDS_FROM + row.id, login: row.name, signInMethod: "guest" };
}

/**
 * Everything a guest may ask the API. The rest is refused, including routes added later:
 * alerts, the archive, AI, system status and guest passes are the owner's.
 */
const GUEST_MAY: Readonly<Record<string, RegExp>> = {
  GET: /^\/api\/(?:session|sources|map\/[a-z0-9-]+)$/,
  POST: /^\/api\/(?:sign-out|(?:lookup|search)\/[a-z0-9-]+)$/,
};
export function guestMay(c: Context<AppEnv>): boolean {
  const { path, method } = c.req;
  if (!/^\/+api(?:\/|$)/i.test(path)) return true;
  return GUEST_MAY[method]?.test(path) ?? false;
}

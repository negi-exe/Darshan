import type { Indicator } from "../../shared/indicator";
import type { SourceAnswer, SourceFailure } from "../../shared/lookup";
import type { LimitStore } from "./http";

/** How long an expired answer may still be shown, with its age, when the source fails. */
const KEEP_STALE_MS = 7 * 24 * 60 * 60 * 1_000;

export interface CachedAnswer {
  answer: SourceAnswer;
  fresh: boolean;
}

export async function readCache(db: D1Database, sourceId: string, { type, value }: Indicator, now: Date): Promise<CachedAnswer | null> {
  const row = await db
    .prepare("SELECT result_json, fresh_until FROM lookup_cache WHERE source_id = ? AND indicator_type = ? AND indicator_value = ? AND delete_after > ?")
    .bind(sourceId, type, value, now.toISOString())
    .first<{ result_json: string; fresh_until: string }>();
  // Written by this Worker from a checked answer, so it is not checked again.
  return row ? { answer: JSON.parse(row.result_json) as SourceAnswer, fresh: row.fresh_until > now.toISOString() } : null;
}

export function writeCache(db: D1Database, sourceId: string, { type, value }: Indicator, answer: SourceAnswer, ttlSeconds: number) {
  const freshUntil = Date.parse(answer.retrievedAt) + ttlSeconds * 1_000;
  return db
    .prepare(
      `INSERT OR REPLACE INTO lookup_cache
         (source_id, indicator_type, indicator_value, status, result_json, source_url, retrieved_at, fresh_until, delete_after)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      sourceId, type, value, answer.status, JSON.stringify(answer), answer.sourceUrl, answer.retrievedAt,
      new Date(freshUntil).toISOString(), new Date(freshUntil + KEEP_STALE_MS).toISOString(),
    );
}

/** Latest state and daily counts, for the source health page. */
export function recordOutcome(db: D1Database, sourceId: string, outcome: SourceAnswer | SourceFailure, ms: number, now: Date) {
  const at = now.toISOString();
  const succeeded = outcome.status === "ok" || outcome.status === "empty";
  return [
    db
      .prepare(
        `INSERT INTO source_health (source_id, last_status, last_message, last_success_at, last_failure_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)
         ON CONFLICT (source_id) DO UPDATE SET last_status = ?2, last_message = ?3,
           last_success_at = coalesce(?4, last_success_at), last_failure_at = coalesce(?5, last_failure_at), updated_at = ?6`,
      )
      .bind(sourceId, outcome.status, "message" in outcome ? outcome.message : null, succeeded ? at : null, succeeded ? null : at, at),
    db
      .prepare(
        `INSERT INTO source_usage (source_id, day, requests, successes, rate_limited, failures, total_ms)
         VALUES (?1, ?2, 1, ?3, ?4, ?5, ?6)
         ON CONFLICT (source_id, day) DO UPDATE SET requests = requests + 1, successes = successes + ?3,
           rate_limited = rate_limited + ?4, failures = failures + ?5, total_ms = total_ms + ?6`,
      )
      .bind(sourceId, at.slice(0, 10), Number(succeeded), Number(outcome.status === "rate_limited"), Number(outcome.status === "unavailable"), Math.round(ms)),
  ];
}

export function limitStore(db: D1Database): LimitStore {
  return {
    blockedUntil: (key) =>
      db.prepare("SELECT next_allowed_at FROM source_limits WHERE limit_key = ? AND next_allowed_at > ?")
        .bind(key, new Date().toISOString())
        .first<string>("next_allowed_at"),
    block: async (key, until) => {
      await db.prepare("INSERT OR REPLACE INTO source_limits (limit_key, next_allowed_at) VALUES (?, ?)").bind(key, until).run();
    },
  };
}

/** Takes the next turn for a source with a minimum gap. One statement, so two requests cannot both win. */
export async function claimTurn(db: D1Database, sourceId: string, gapMs: number, now: Date): Promise<{ ok: true } | { ok: false; retryAt: string }> {
  const key = `source:${sourceId}`;
  const at = now.toISOString();
  const claim = await db
    .prepare(
      `INSERT INTO source_limits (limit_key, next_allowed_at) VALUES (?1, ?2)
       ON CONFLICT (limit_key) DO UPDATE SET next_allowed_at = ?2 WHERE next_allowed_at <= ?3
       RETURNING limit_key`,
    )
    .bind(key, new Date(now.getTime() + gapMs).toISOString(), at)
    .first();
  if (claim) return { ok: true };
  const retryAt = await db.prepare("SELECT next_allowed_at FROM source_limits WHERE limit_key = ?").bind(key).first<string>("next_allowed_at");
  return { ok: false, retryAt: retryAt ?? new Date(now.getTime() + gapMs).toISOString() };
}

export const USER_LIMIT = { lookups: 240, seconds: 60 } as const;

/** Counts one lookup. Returns when to try again if the user is over the limit. */
export async function countLookup(db: D1Database, userId: number, now: Date): Promise<string | null> {
  const seconds = Math.floor(now.getTime() / 1_000);
  const start = seconds - (seconds % USER_LIMIT.seconds);
  const count = await db
    .prepare(
      `INSERT INTO user_rate_limits (user_id, window_start, request_count) VALUES (?, ?, 1)
       ON CONFLICT (user_id, window_start) DO UPDATE SET request_count = request_count + 1
       RETURNING request_count`,
    )
    .bind(userId, start)
    .first<number>("request_count");
  return (count ?? 1) > USER_LIMIT.lookups ? new Date((start + USER_LIMIT.seconds) * 1_000).toISOString() : null;
}

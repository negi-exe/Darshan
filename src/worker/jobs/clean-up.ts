import { KEEP_DAYS } from "../../shared/alerts";
import { sliceName } from "../../shared/map";

const DAY_MS = 24 * 60 * 60 * 1_000;
const KEEP_USAGE_DAYS = 90;

/** Deletes everything past its date. Every statement uses an index. */
export async function cleanUp(db: D1Database, now: Date): Promise<Record<string, number>> {
  const at = now.toISOString();
  const jobs = {
    lookup_cache: db.prepare("DELETE FROM lookup_cache WHERE delete_after <= ?").bind(at),
    source_limits: db.prepare("DELETE FROM source_limits WHERE next_allowed_at <= ?").bind(at),
    source_usage: db.prepare("DELETE FROM source_usage WHERE day < ?").bind(new Date(now.getTime() - KEEP_USAGE_DAYS * DAY_MS).toISOString().slice(0, 10)),
    user_rate_limits: db.prepare("DELETE FROM user_rate_limits WHERE window_start < ?").bind(Math.floor((now.getTime() - DAY_MS) / 1_000)),
    alert_hits: db.prepare("DELETE FROM alert_hits WHERE retrieved_at < ?").bind(new Date(now.getTime() - KEEP_DAYS * DAY_MS).toISOString()),
    watchlist_changes: db.prepare("DELETE FROM watchlist_changes WHERE detected_at < ?").bind(new Date(now.getTime() - KEEP_DAYS * DAY_MS).toISOString()),
    headline_slices: db.prepare("DELETE FROM headline_slices WHERE slice < ?").bind(sliceName(now.getTime() - KEEP_DAYS * DAY_MS)),
    guest_sessions: db.prepare("DELETE FROM guest_sessions WHERE expires_at <= ?").bind(at),
    guest_passes: db.prepare("DELETE FROM guest_passes WHERE expires_at <= ?").bind(at),
    sessions: db.prepare("DELETE FROM sessions WHERE expires_at <= ?").bind(at),
  };
  const results = await db.batch(Object.values(jobs));
  return Object.fromEntries(Object.keys(jobs).map((name, index) => [name, results[index]?.meta.changes ?? 0]));
}

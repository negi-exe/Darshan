import { Hono } from "hono";
import type { HealthRow, SourceHealth } from "../../shared/health";
import type { AppEnv } from "../app";
import { SOURCES } from "../sources/registry";
import { isConfigured, readKey } from "../sources/run";

/** For the owner only: `guestMay` in auth/guest.ts refuses guests before they get here. */
export const healthRoutes = new Hono<AppEnv>();

interface Health { id: string; lastStatus: HealthRow["lastStatus"]; lastMessage: string | null; lastSuccessAt: string | null; lastFailureAt: string | null }
interface Usage { id: string; day: string; requests: number; rateLimited: number; failures: number; ms: number }
const DAY_MS = 24 * 60 * 60 * 1_000;

healthRoutes.get("/source-health", async (c) => {
  const now = new Date();
  const { DB } = c.env;
  const since = (days: number) => new Date(now.getTime() - (days - 1) * DAY_MS).toISOString().slice(0, 10);
  const [health, usage, limits] = await DB.batch([
    DB.prepare("SELECT source_id AS id, last_status AS lastStatus, last_message AS lastMessage, last_success_at AS lastSuccessAt, last_failure_at AS lastFailureAt FROM source_health ORDER BY source_id"),
    DB.prepare("SELECT source_id AS id, day, requests, rate_limited AS rateLimited, failures, total_ms AS ms FROM source_usage WHERE day >= ?").bind(since(7)),
    DB.prepare("SELECT limit_key AS key, next_allowed_at AS until FROM source_limits WHERE next_allowed_at > ?").bind(now.toISOString()),
  ]);
  const states = new Map((health?.results as Health[]).map((row) => [row.id, row]));
  const days = Map.groupBy(usage?.results as Usage[], ({ id }) => id);
  const waits = limits?.results as { key: string; until: string }[];

  const row = (id: string): HealthRow => {
    const sum = (key: "requests" | "rateLimited" | "failures" | "ms") => (days.get(id) ?? []).reduce((total, entry) => total + entry[key], 0);
    const requests = sum("requests");
    return {
      ...(states.get(id) ?? { id, lastStatus: null, lastMessage: null, lastSuccessAt: null, lastFailureAt: null }),
      week: { requests, rateLimited: sum("rateLimited"), failures: sum("failures"), averageMs: requests > 0 ? Math.round(sum("ms") / requests) : 0 },
    };
  };
  const own = new Set(SOURCES.map(({ id }) => id));
  return c.json({
    checkedAt: now.toISOString(),
    sources: SOURCES.map((source) => {
      const { id, name, limit, quota, requiresKey, usesKey, keyUrl, hosts } = source;
      const secret = requiresKey ?? usesKey;
      const until = waits.filter(({ key }) => key === `source:${id}` || (key.startsWith("host:") && hosts.has(key.slice(5)))).map(({ until: at }) => at).sort().at(-1);
      // A refused request is not counted: the source gave nothing for it.
      const used = (days.get(id) ?? []).filter(({ day }) => day >= since(quota?.days ?? 1)).reduce((total, entry) => total + entry.requests - entry.rateLimited, 0);
      return {
        ...row(id), name, limit,
        configured: isConfigured(source, c.env),
        key: secret ? { name: secret, required: requiresKey !== undefined, added: readKey(source, c.env) !== undefined, url: keyUrl ?? source.termsUrl } : null,
        quota: quota ? { used, ...quota } : null,
        waitUntil: until ?? null,
      };
    }),
    feeds: [...states.keys()].filter((id) => !own.has(id)).map(row),
  } satisfies SourceHealth);
});

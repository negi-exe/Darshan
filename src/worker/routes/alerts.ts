import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { MOST_ALERTS, newAlertSchema, type AlertHit, type AlertRule, type Alerts, type NewAlert } from "../../shared/alerts";
import type { ApiErrorBody } from "../../shared/api";
import type { AppEnv } from "../app";
import { checkAlerts } from "../jobs/check-alerts";
import { countLookup } from "../sources/store";

export const alertRoutes = new Hono<AppEnv>();

alertRoutes.get("/alerts", async (c) => c.json(await readAlerts(c)));

alertRoutes.post(
  "/alerts",
  bodyLimit({ maxSize: 4 * 1_024, onError: (c) => problem(c as Context<AppEnv>, 413, "too_large", "That request is too large.") }),
  async (c) => {
    const body = newAlertSchema.safeParse(await c.req.json().catch(() => undefined));
    if (!body.success) return problem(c, 400, "invalid_alert", "That alert cannot be set. Check the number and the words.");
    const { DB } = c.env;
    const { userId } = c.var.identity;
    const now = new Date();
    // It asks a source straight away, so it counts as a lookup.
    if (await countLookup(DB, userId, now)) return problem(c, 429, "too_many_lookups", "Too many requests in the last minute. Wait a minute and try again.");
    if (((await DB.prepare("SELECT count(*) AS n FROM alert_rules WHERE owner_id = ?").bind(userId).first<number>("n")) ?? 0) >= MOST_ALERTS) {
      return problem(c, 409, "too_many_alerts", `You already have ${MOST_ALERTS} alerts. Delete one first.`);
    }
    const id = crypto.randomUUID();
    const { kind, subject, label, measure, threshold } = columns(body.data);
    const { meta } = await DB
      .prepare("INSERT INTO alert_rules (id, owner_id, kind, subject, label, measure, threshold, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (owner_id, kind, subject, measure, threshold) DO NOTHING")
      .bind(id, userId, kind, subject, label, measure, threshold, now.toISOString())
      .run();
    if (meta.changes === 0) return problem(c, 409, "same_alert", "You already have this alert.");
    if (kind !== "headline") await checkAlerts(DB, now, id);
    return c.json(await readAlerts(c));
  },
);

alertRoutes.post("/alerts/seen", async (c) => {
  await c.env.DB
    .prepare("UPDATE alert_hits SET seen_at = ? WHERE seen_at IS NULL AND rule_id IN (SELECT id FROM alert_rules WHERE owner_id = ?)")
    .bind(new Date().toISOString(), c.var.identity.userId)
    .run();
  return c.body(null, 204);
});

// The same answer whether the alert belongs to someone else or does not exist.
alertRoutes.post("/alerts/:id/delete", async (c) => {
  const { meta } = await c.env.DB.prepare("DELETE FROM alert_rules WHERE id = ? AND owner_id = ?").bind(c.req.param("id"), c.var.identity.userId).run();
  return meta.changes > 0 ? c.body(null, 204) : problem(c, 404, "unknown_alert", "That alert no longer exists. Reload the page.");
});

function columns(alert: NewAlert) {
  if (alert.kind === "price") return { ...alert, label: alert.subject };
  if (alert.kind === "quake") return { ...alert, subject: "", label: "Earthquakes", measure: "magnitude" };
  if (alert.kind === "headline") return { ...alert, label: alert.subject, measure: "words", threshold: 0 };
  return alert;
}

async function readAlerts(c: Context<AppEnv>): Promise<Alerts> {
  const { DB } = c.env;
  const { userId } = c.var.identity;
  const [rules, hits, unseen] = await DB.batch([
    DB.prepare(`SELECT id, kind, subject, label, measure, threshold, checked_at AS checkedAt, checked_value AS checkedValue, problem
                FROM alert_rules WHERE owner_id = ? ORDER BY created_at DESC`).bind(userId),
    DB.prepare(`SELECT h.id, h.title, h.link, h.source_name AS sourceName, h.source_url AS sourceUrl, h.retrieved_at AS retrievedAt, h.raw_json AS raw, h.seen_at IS NOT NULL AS seen
                FROM alert_hits h JOIN alert_rules r ON r.id = h.rule_id WHERE r.owner_id = ? ORDER BY h.retrieved_at DESC LIMIT 100`).bind(userId),
    DB.prepare("SELECT count(*) AS n FROM alert_hits h JOIN alert_rules r ON r.id = h.rule_id WHERE r.owner_id = ? AND h.seen_at IS NULL").bind(userId),
  ]);
  return {
    rules: (rules?.results ?? []) as AlertRule[],
    hits: ((hits?.results ?? []) as (Omit<AlertHit, "raw" | "seen"> & { raw: string; seen: number })[]).map((hit) => ({ ...hit, raw: JSON.parse(hit.raw) as unknown, seen: hit.seen === 1 })),
    unseen: (unseen?.results[0] as { n: number } | undefined)?.n ?? 0,
  };
}

function problem(c: Context<AppEnv>, status: 400 | 404 | 409 | 413 | 429, code: string, message: string) {
  return c.json({ error: { code, message, requestId: c.var.requestId } } satisfies ApiErrorBody, status);
}

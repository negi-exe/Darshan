import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { z } from "zod";
import type { ApiErrorBody } from "../../shared/api";
import { caughtUpSchema, lookSchema, seenSchema } from "../../shared/today";
import type { AppEnv } from "../app";

/** For the owner only. A guest's browser remembers for itself. */
export const todayRoutes = new Hono<AppEnv>();

todayRoutes.get("/today", async (c) => {
  const row = await c.env.DB.prepare("SELECT looked_at AS at, state_json AS seen FROM today_looks WHERE owner_id = ?").bind(c.var.identity.userId).first<{ at: string; seen: string }>();
  return c.json({ look: row ? { at: row.at, seen: seenSchema.parse(JSON.parse(row.seen)) } : null } satisfies z.infer<typeof lookSchema>);
});

todayRoutes.post(
  "/today",
  bodyLimit({ maxSize: 16 * 1_024, onError: (c) => problem(c as Context<AppEnv>, 413, "too_large", "That request is too large.") }),
  async (c) => {
    const body = caughtUpSchema.safeParse(await c.req.json().catch(() => undefined));
    if (!body.success) return problem(c, 400, "invalid_request", "That could not be saved. Reload the page and try again.");
    const { seen, alertsUpTo, changesUpTo } = body.data;
    const { DB } = c.env;
    const { userId } = c.var.identity;
    const at = new Date().toISOString();
    await DB.batch([
      DB.prepare("INSERT INTO today_looks (owner_id, looked_at, state_json) VALUES (?, ?, ?) ON CONFLICT (owner_id) DO UPDATE SET looked_at = excluded.looked_at, state_json = excluded.state_json").bind(userId, at, JSON.stringify(seen)),
      ...(alertsUpTo ? [DB.prepare("UPDATE alert_hits SET seen_at = ? WHERE seen_at IS NULL AND retrieved_at <= ? AND rule_id IN (SELECT id FROM alert_rules WHERE owner_id = ?)").bind(at, alertsUpTo, userId)] : []),
      ...(changesUpTo ? [DB.prepare("UPDATE watchlist_changes SET seen_at = ? WHERE seen_at IS NULL AND detected_at <= ? AND item_id IN (SELECT id FROM watchlist_items WHERE owner_id = ?)").bind(at, changesUpTo, userId)] : []),
    ]);
    return c.json({ look: { at, seen } } satisfies z.infer<typeof lookSchema>);
  },
);

function problem(c: Context<AppEnv>, status: 400 | 413, code: string, message: string) {
  return c.json({ error: { code, message, requestId: c.var.requestId } } satisfies ApiErrorBody, status);
}

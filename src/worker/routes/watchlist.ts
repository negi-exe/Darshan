import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import type { ApiErrorBody } from "../../shared/api";
import { detectIndicator, type Indicator } from "../../shared/indicator";
import { lookupRequestSchema } from "../../shared/lookup";
import { CHECK_KINDS, checksFor, linkSchema, MOST_LINKS, MOST_WATCHED, newLinksSchema, type Check, type CheckKind, type Facts, type Watchlist } from "../../shared/watchlist";
import type { AppEnv } from "../app";
import { checkNow } from "../jobs/check-watchlist";
import { countLookup } from "../sources/store";

/** For the owner only: `guestMay` in auth/guest.ts refuses guests before they get here. Their list stays in their browser. */
export const watchlistRoutes = new Hono<AppEnv>();
watchlistRoutes.use("/watchlist/*", bodyLimit({ maxSize: 256 * 1_024, onError: (c) => problem(c as Context<AppEnv>, 413, "too_large", "That request is too large.") }));

watchlistRoutes.get("/watchlist", async (c) => c.json(await readWatchlist(c)));

watchlistRoutes.post("/watchlist/items", async (c) => {
  const body = lookupRequestSchema.safeParse(await c.req.json().catch(() => undefined));
  const detected = body.success ? detectIndicator(body.data.indicator.value) : undefined;
  if (!body.success || !detected?.ok || detected.indicator.type !== body.data.indicator.type || detected.indicator.value !== body.data.indicator.value) {
    return problem(c, 400, "invalid_indicator", detected && !detected.ok ? detected.message : "Search for that again. It was not in its standard form.");
  }
  const { type, value } = detected.indicator;
  const kinds = checksFor(type);
  if (kinds.length === 0) return problem(c, 400, "not_watchable", "Only domains and CVEs can be checked for changes.");
  const { DB } = c.env;
  const { userId } = c.var.identity;
  const known = await DB
    .prepare("SELECT count(*) AS n, coalesce(sum(indicator_type = ? AND indicator_value = ?), 0) AS same FROM watchlist_items WHERE owner_id = ?")
    .bind(type, value, userId).first<{ n: number; same: number }>();
  if (known && known.same === 0) {
    if (known.n >= MOST_WATCHED) return problem(c, 409, "too_many_items", `You already watch ${MOST_WATCHED} things for changes. Remove one first.`);
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    await DB.batch([
      DB.prepare("INSERT INTO watchlist_items (id, owner_id, indicator_type, indicator_value, created_at) VALUES (?, ?, ?, ?, ?)").bind(id, userId, type, value, now),
      ...kinds.map((kind) => DB.prepare("INSERT INTO watchlist_checks (item_id, check_kind, next_at) VALUES (?, ?, ?)").bind(id, kind, now)),
    ]);
  }
  return c.json(await readWatchlist(c));
});

// One kind at a time, because one request asks one source.
watchlistRoutes.post("/watchlist/items/:id/check/:kind", async (c) => {
  const kind = z.enum(CHECK_KINDS).safeParse(c.req.param("kind"));
  const { DB } = c.env;
  const { userId } = c.var.identity;
  const now = new Date();
  if (await countLookup(DB, userId, now)) return problem(c, 429, "too_many_lookups", "Too many requests in the last minute. Wait a minute and try again.");
  const checked = kind.success ? await checkNow(DB, userId, c.req.param("id"), kind.data, now) : null;
  return checked ? c.json(await readWatchlist(c)) : problem(c, 404, "unknown_item", "That is no longer on your watchlist. Reload the page.");
});

watchlistRoutes.post("/watchlist/items/:id/delete", async (c) => {
  const { meta } = await c.env.DB.prepare("DELETE FROM watchlist_items WHERE id = ? AND owner_id = ?").bind(c.req.param("id"), c.var.identity.userId).run();
  return meta.changes > 0 ? c.json(await readWatchlist(c)) : problem(c, 404, "unknown_item", "That is no longer on your watchlist. Reload the page.");
});

watchlistRoutes.post("/watchlist/seen", async (c) => {
  await c.env.DB
    .prepare("UPDATE watchlist_changes SET seen_at = ? WHERE seen_at IS NULL AND item_id IN (SELECT id FROM watchlist_items WHERE owner_id = ?)")
    .bind(new Date().toISOString(), c.var.identity.userId).run();
  return c.json(await readWatchlist(c));
});

watchlistRoutes.post("/watchlist/links", async (c) => {
  const body = newLinksSchema.safeParse(await c.req.json().catch(() => undefined));
  if (!body.success) return problem(c, 400, "invalid_link", "That page cannot be kept.");
  const { DB } = c.env;
  const { userId } = c.var.identity;
  const { results } = await DB.prepare("SELECT link FROM watchlist_links WHERE owner_id = ?").bind(userId).all<{ link: string }>();
  const kept = new Set(results.map(({ link }) => link));
  const added = [...new Map(body.data.links.map((link) => [link.to, link])).values()].filter(({ to }) => !kept.has(to));
  if (kept.size + added.length > MOST_LINKS) return problem(c, 409, "too_many_links", `The watchlist holds ${MOST_LINKS} pages. Remove some first.`);
  const now = new Date().toISOString();
  if (added.length > 0) await DB.batch(added.map(({ to, title }) => DB.prepare("INSERT INTO watchlist_links (owner_id, link, title, created_at) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING").bind(userId, to, title, now)));
  return c.json(await readWatchlist(c));
});

watchlistRoutes.post("/watchlist/links/delete", async (c) => {
  const body = linkSchema.pick({ to: true }).safeParse(await c.req.json().catch(() => undefined));
  if (!body.success) return problem(c, 400, "invalid_link", "That page cannot be removed.");
  await c.env.DB.prepare("DELETE FROM watchlist_links WHERE owner_id = ? AND link = ?").bind(c.var.identity.userId, body.data.to).run();
  return c.json(await readWatchlist(c));
});

async function readWatchlist(c: Context<AppEnv>): Promise<Watchlist> {
  const { DB } = c.env;
  const owned = (sql: string) => DB.prepare(sql).bind(c.var.identity.userId);
  const [items, checks, changes, unseen, links] = await DB.batch([
    owned("SELECT id, indicator_type AS type, indicator_value AS value FROM watchlist_items WHERE owner_id = ? ORDER BY created_at DESC"),
    // Only what the page shows. The rest of the state can be long.
    owned(`SELECT c.item_id AS itemId, c.check_kind AS kind, c.tried_at AS triedAt, c.problem, c.state_json -> '$.facts' AS facts, c.state_json ->> '$.reading' AS reading, c.source_url AS sourceUrl, c.retrieved_at AS retrievedAt
           FROM watchlist_items i JOIN watchlist_checks c ON c.item_id = i.id WHERE i.owner_id = ?`),
    owned(`SELECT h.id, i.indicator_type AS type, i.indicator_value AS value, h.check_kind AS kind, h.before_json AS before, h.after_json AS after, h.raw_json AS raw, h.source_url AS sourceUrl,
             h.before_at AS beforeAt, h.detected_at AS detectedAt, h.seen_at IS NOT NULL AS seen
           FROM watchlist_items i JOIN watchlist_changes h ON h.item_id = i.id WHERE i.owner_id = ? ORDER BY h.detected_at DESC LIMIT 50`),
    owned("SELECT count(*) AS n FROM watchlist_items i JOIN watchlist_changes h ON h.item_id = i.id WHERE i.owner_id = ? AND h.seen_at IS NULL"),
    owned("SELECT title, link AS \"to\" FROM watchlist_links WHERE owner_id = ? ORDER BY created_at, title"),
  ]);
  const rows = (checks?.results ?? []) as (Omit<Check, "facts" | "reading"> & { itemId: string; facts: string | null; reading: number | null })[];
  return {
    items: ((items?.results ?? []) as { id: string; type: Indicator["type"]; value: string }[]).map(({ id, type, value }) => ({
      id, indicator: { type, value },
      checks: rows.filter(({ itemId }) => itemId === id).map(({ kind, triedAt, problem: why, facts, reading, sourceUrl, retrievedAt }) => ({ kind, triedAt, problem: why, facts: facts === null ? null : JSON.parse(facts) as Facts, reading: reading === 1, sourceUrl, retrievedAt })),
    })),
    links: (links?.results ?? []) as Watchlist["links"],
    changes: ((changes?.results ?? []) as { id: string; type: Indicator["type"]; value: string; kind: CheckKind; before: string; after: string; raw: string; sourceUrl: string; beforeAt: string; detectedAt: string; seen: number }[])
      .map(({ type, value, before, after, raw, seen, ...rest }) => ({ ...rest, indicator: { type, value }, before: JSON.parse(before) as Facts, after: JSON.parse(after) as Facts, raw: JSON.parse(raw) as unknown, seen: seen === 1 })),
    unseen: (unseen?.results[0] as { n: number } | undefined)?.n ?? 0,
  };
}

function problem(c: Context<AppEnv>, status: 400 | 404 | 409 | 413 | 429, code: string, message: string) {
  return c.json({ error: { code, message, requestId: c.var.requestId } } satisfies ApiErrorBody, status);
}

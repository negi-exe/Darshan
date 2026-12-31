import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { z } from "zod";
import { plainWords } from "../../shared/alerts";
import type { ApiErrorBody } from "../../shared/api";
import { archiveRequestSchema, MOST_RESULTS, saveHeadlinesSchema, type archiveSchema, type coverageSchema, type Headline } from "../../shared/headlines";
import { sliceName } from "../../shared/map";
import type { AppEnv } from "../app";
import { checkHeadlines } from "../jobs/check-alerts";
import { headlineList, isRecentSlice } from "../map/feeds";

export const headlineRoutes = new Hono<AppEnv>();
const DAY_MS = 86_400_000;

/** What the archive holds. */
headlineRoutes.get("/headlines", async (c) => {
  const { DB } = c.env;
  const { userId } = c.var.identity;
  const [recent, all] = await DB.batch([
    DB.prepare("SELECT slice FROM headline_slices WHERE owner_id = ? AND slice >= ? ORDER BY slice").bind(userId, sliceName(Date.now() - DAY_MS)),
    DB.prepare("SELECT count(*) AS slices, coalesce(sum(item_count), 0) AS headlines, min(slice) AS oldest FROM headline_slices WHERE owner_id = ?").bind(userId),
  ]);
  const { slices, headlines, oldest } = all?.results[0] as { slices: number; headlines: number; oldest: string | null };
  return c.json({ recent: ((recent?.results ?? []) as { slice: string }[]).map(({ slice }) => slice), slices, headlines, oldest } satisfies z.infer<typeof coverageSchema>);
});

/**
 * Keeps the headlines of one quarter-hour, already picked out by the browser. Unpacking GDELT's
 * file takes more CPU than the free plan gives the Worker.
 */
headlineRoutes.post(
  "/headlines",
  bodyLimit({ maxSize: 512 * 1_024, onError: (c) => problem(c as Context<AppEnv>, 413, "too_large", "That request is too large.") }),
  async (c) => {
    const now = new Date();
    const body = saveHeadlinesSchema.safeParse(await c.req.json().catch(() => undefined));
    if (!body.success || !isRecentSlice(body.data.slice, now)) return problem(c, 400, "invalid_headlines", "Those headlines could not be saved. Reload the page.");
    const { slice, items, retrievedAt } = body.data;
    const { userId } = c.var.identity;
    const url = headlineList(slice);
    // The browser's clock may be ahead.
    const at = retrievedAt < now.toISOString() ? retrievedAt : now.toISOString();
    const { meta } = await c.env.DB
      .prepare("INSERT INTO headline_slices (owner_id, slice, item_count, items_json, source_url, retrieved_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (owner_id, slice) DO NOTHING")
      .bind(userId, slice, items.length, JSON.stringify(items), url, at)
      .run();
    const saved = meta.changes > 0;
    return c.json({ saved, alerts: saved ? await checkHeadlines(c.env.DB, userId, items, { url, retrievedAt: at }) : 0 });
  },
);

// The words are in the body, so they cannot end up in a request log.
headlineRoutes.post(
  "/headlines/search",
  bodyLimit({ maxSize: 4 * 1_024, onError: (c) => problem(c as Context<AppEnv>, 413, "too_large", "That request is too large.") }),
  async (c) => {
    const body = archiveRequestSchema.safeParse(await c.req.json().catch(() => undefined));
    if (!body.success) return problem(c, 400, "invalid_request", "Check the words and the dates.");
    const { text, from, to } = body.data;
    const words = plainWords(text).split(" ").filter(Boolean).slice(0, 8);
    const range = [c.var.identity.userId, `${from.replaceAll("-", "")}000000`, `${to.replaceAll("-", "")}235959`] as const;
    const { DB } = c.env;
    const [found, held] = await DB.batch([
      DB.prepare(
        `SELECT h.slice, h.source_url AS sourceUrl, h.retrieved_at AS retrievedAt, j.value AS item
         FROM headline_slices h, json_each(h.items_json) j
         WHERE h.owner_id = ? AND h.slice BETWEEN ? AND ?${" AND instr(lower(json_extract(j.value, '$.title')), ?) > 0".repeat(words.length)}
         ORDER BY h.slice DESC LIMIT ${MOST_RESULTS + 1}`,
      ).bind(...range, ...words),
      DB.prepare("SELECT count(*) AS n FROM headline_slices WHERE owner_id = ? AND slice BETWEEN ? AND ?").bind(...range),
    ]);
    const rows = (found?.results ?? []) as { slice: string; sourceUrl: string; retrievedAt: string; item: string }[];
    return c.json({
      results: rows.slice(0, MOST_RESULTS).map(({ item, ...row }) => ({ ...(JSON.parse(item) as Headline), ...row })),
      more: rows.length > MOST_RESULTS,
      slices: (held?.results[0] as { n: number } | undefined)?.n ?? 0,
    } satisfies z.infer<typeof archiveSchema>);
  },
);

function problem(c: Context<AppEnv>, status: 400 | 413, code: string, message: string) {
  return c.json({ error: { code, message, requestId: c.var.requestId } } satisfies ApiErrorBody, status);
}

import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { z } from "zod";
import type { ApiErrorBody } from "../../shared/api";
import { MOST_PASSES, newPassSchema, type madePassSchema, type Pass, type passesSchema } from "../../shared/guests";
import type { AppEnv } from "../app";
import { hashCode, newCode } from "../auth/guest";

/** For the owner only: `guestMay` in auth/guest.ts refuses guests before they get here. */
export const guestRoutes = new Hono<AppEnv>();

guestRoutes.get("/guests", async (c) => c.json({ passes: await readPasses(c.env.DB) } satisfies z.infer<typeof passesSchema>));

guestRoutes.post(
  "/guests",
  bodyLimit({ maxSize: 1_024, onError: (c) => problem(c as Context<AppEnv>, 413, "too_large", "That request is too large.") }),
  async (c) => {
    const body = newPassSchema.safeParse(await c.req.json().catch(() => undefined));
    if (!body.success) return problem(c, 400, "invalid_pass", "An id has 2 to 30 letters, numbers, dashes or underscores.");
    const { name, days } = body.data;
    const { DB } = c.env;
    const now = new Date();
    await DB.prepare("DELETE FROM guest_passes WHERE expires_at <= ?").bind(now.toISOString()).run();
    const passes = await readPasses(DB);
    if (passes.some((pass) => pass.name === name)) return problem(c, 409, "same_pass", `${name} already has a pass. End it first to make a new code.`);
    if (passes.length >= MOST_PASSES) return problem(c, 409, "too_many_passes", `You already have ${MOST_PASSES} passes. End one first.`);
    const code = newCode();
    await DB
      .prepare("INSERT INTO guest_passes (name, code_hash, created_at, expires_at) VALUES (?, ?, ?, ?)")
      .bind(name, await hashCode(code), now.toISOString(), new Date(now.getTime() + days * 86_400_000).toISOString())
      .run();
    return c.json({ passes: await readPasses(DB), name, code } satisfies z.infer<typeof madePassSchema>);
  },
);

guestRoutes.post("/guests/:id/end", async (c) => {
  const { meta } = await c.env.DB.prepare("DELETE FROM guest_passes WHERE id = ?").bind(Number(c.req.param("id")) || 0).run();
  return meta.changes > 0 ? c.body(null, 204) : problem(c, 404, "unknown_pass", "That pass no longer exists. Reload the page.");
});

async function readPasses(db: D1Database): Promise<Pass[]> {
  const { results } = await db
    .prepare("SELECT id, name, created_at AS createdAt, expires_at AS expiresAt, last_sign_in_at AS lastSignInAt FROM guest_passes WHERE expires_at > ? ORDER BY name")
    .bind(new Date().toISOString())
    .all<Pass>();
  return results;
}

function problem(c: Context<AppEnv>, status: 400 | 404 | 409 | 413, code: string, message: string) {
  return c.json({ error: { code, message, requestId: c.var.requestId } } satisfies ApiErrorBody, status);
}

import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { z } from "zod";
import type { ApiErrorBody } from "../../shared/api";
import { caseChangeSchema, LONGEST_RAW, mayKeep, MOST_CASES, MOST_FINDINGS, MOST_NOTES, newCaseSchema, noteSchema, ratingSchema, saveSchema, tagsSchema, type Case, type caseListSchema, type savedSchema } from "../../shared/cases";
import type { AppEnv } from "../app";

/** For the owner only: `guestMay` in auth/guest.ts refuses guests before they get here. */
export const caseRoutes = new Hono<AppEnv>();

/**
 * The case, only when it belongs to whoever asks. In every statement ?1 is the case and ?2 the owner.
 * Rows inside a case have no owner of their own, so none is read or written without this.
 */
const OWNED = "(SELECT id FROM cases WHERE id = ?1 AND owner_id = ?2)";

caseRoutes.use("/cases/*", bodyLimit({ maxSize: 512 * 1_024, onError: (c) => problem(c as Context<AppEnv>, 413, "too_large", "That request is too large.") }));

caseRoutes.get("/cases", async (c) => {
  const { results } = await c.env.DB
    .prepare(
      `SELECT id, title, status, created_at AS createdAt, updated_at AS updatedAt,
         (SELECT count(*) FROM case_findings WHERE case_id = cases.id) AS findings,
         (SELECT json_group_array(tag) FROM case_tags WHERE case_id = cases.id) AS tags
       FROM cases WHERE owner_id = ? ORDER BY updated_at DESC LIMIT ?`,
    )
    .bind(c.var.identity.userId, MOST_CASES)
    .all<{ id: string; title: string; status: "open" | "closed"; createdAt: string; updatedAt: string; findings: number; tags: string }>();
  return c.json({ cases: results.map((row) => ({ ...row, tags: JSON.parse(row.tags) as string[] })) } satisfies z.infer<typeof caseListSchema>);
});

caseRoutes.post("/cases", async (c) => {
  const body = await read(c, newCaseSchema);
  if (!body) return problem(c, 400, "invalid_case", "A case needs a title of 1 to 200 characters.");
  const { DB } = c.env;
  const { userId } = c.var.identity;
  if (((await DB.prepare("SELECT count(*) AS n FROM cases WHERE owner_id = ?").bind(userId).first<number>("n")) ?? 0) >= MOST_CASES) {
    return problem(c, 409, "too_many_cases", `You already have ${MOST_CASES} cases. Delete one first.`);
  }
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  await DB.batch([
    DB.prepare("INSERT INTO cases (id, owner_id, title, created_at, updated_at) VALUES (?, ?, ?, ?, ?)").bind(id, userId, body.title, now, now),
    event(DB, id, userId, "created", {}, now),
  ]);
  return c.json({ id });
});

caseRoutes.get("/cases/:id", async (c) => {
  const { DB } = c.env;
  const bound = (sql: string) => DB.prepare(sql).bind(c.req.param("id"), c.var.identity.userId);
  const [found, tags, findings, runs, notes, events] = await DB.batch([
    bound("SELECT id, title, description, status, created_at AS createdAt, updated_at AS updatedAt FROM cases WHERE id = ?1 AND owner_id = ?2"),
    bound(`SELECT tag FROM case_tags WHERE case_id = ${OWNED} ORDER BY tag`),
    bound(
      `SELECT id, indicator_type AS indicatorType, indicator_value AS indicatorValue, title, value, source_id AS sourceId, source_name AS sourceName, source_url AS sourceUrl,
         retrieved_at AS retrievedAt, saved_at AS savedAt, raw_json AS rawJson, source_reliability AS reliability, info_credibility AS credibility, rated_at AS ratedAt
       FROM case_findings WHERE case_id = ${OWNED} ORDER BY saved_at, rowid`,
    ),
    bound(
      `SELECT indicator_type AS indicatorType, indicator_value AS indicatorValue, source_id AS sourceId, source_name AS sourceName, source_url AS sourceUrl, status, message, attempted_at AS attemptedAt
       FROM case_source_runs WHERE case_id = ${OWNED} ORDER BY attempted_at, rowid LIMIT 1000`,
    ),
    bound(`SELECT id, finding_id AS findingId, body, created_at AS createdAt, updated_at AS updatedAt FROM case_notes WHERE case_id = ${OWNED} ORDER BY created_at, rowid`),
    bound(`SELECT id, kind, detail_json AS detailJson, created_at AS createdAt FROM case_events WHERE case_id = ${OWNED} ORDER BY created_at DESC, id DESC LIMIT 300`),
  ]);
  const about = found?.results[0] as Omit<Case, "tags" | "findings" | "runs" | "notes" | "events"> | undefined;
  if (!about) return missing(c);
  return c.json({
    ...about,
    tags: ((tags?.results ?? []) as { tag: string }[]).map(({ tag }) => tag),
    findings: (findings?.results ?? []) as Case["findings"],
    runs: (runs?.results ?? []) as Case["runs"],
    notes: (notes?.results ?? []) as Case["notes"],
    events: (events?.results ?? []) as Case["events"],
  } satisfies Case);
});

caseRoutes.post("/cases/:id", async (c) => {
  const change = await read(c, caseChangeSchema);
  if (!change) return problem(c, 400, "invalid_case", "That change cannot be saved. Check the length of the title and description.");
  return write(c, (db, id, owner, now) => [
    db.prepare("UPDATE cases SET title = coalesce(?3, title), description = coalesce(?4, description), status = coalesce(?5, status) WHERE id = ?1 AND owner_id = ?2")
      .bind(id, owner, change.title ?? null, change.description ?? null, change.status ?? null),
    event(db, id, owner, change.status ? (change.status === "closed" ? "closed" : "reopened") : "edited", {}, now),
  ]);
});

caseRoutes.post("/cases/:id/delete", async (c) => {
  const { meta } = await c.env.DB.prepare("DELETE FROM cases WHERE id = ? AND owner_id = ?").bind(c.req.param("id"), c.var.identity.userId).run();
  return meta.changes > 0 ? c.body(null, 204) : missing(c);
});

caseRoutes.post("/cases/:id/tags", async (c) => {
  const body = await read(c, tagsSchema);
  if (!body) return problem(c, 400, "invalid_tags", "Use up to 20 tags of at most 50 characters each.");
  const tags = [...new Set(body.tags)];
  return write(c, (db, id, owner, now) => [
    db.prepare(`DELETE FROM case_tags WHERE case_id = ${OWNED}`).bind(id, owner),
    db.prepare(`INSERT INTO case_tags (case_id, tag) SELECT ?1, value FROM json_each(?3) WHERE ?1 = ${OWNED}`).bind(id, owner, JSON.stringify(tags)),
    event(db, id, owner, "tagged", { tags }, now),
  ]);
});

caseRoutes.post("/cases/:id/findings", async (c) => {
  const body = await read(c, saveSchema);
  if (!body) return problem(c, 400, "invalid_findings", "Those findings cannot be saved. Reload the page and try again.");
  const { indicator, findings, runs } = body;
  if (!findings.every(({ sourceUrl }) => mayKeep(sourceUrl))) return problem(c, 400, "not_allowed", "This registry’s terms do not allow keeping its records.");
  const rows = findings.map(({ raw, ...finding }) => ({ ...finding, id: crypto.randomUUID(), raw: JSON.stringify(raw ?? null) }));
  if (rows.some(({ raw }) => raw.length > LONGEST_RAW)) return problem(c, 400, "too_large", "One of these findings is too large to save.");

  const { DB } = c.env;
  const id = c.req.param("id");
  const { userId } = c.var.identity;
  const kept = await DB.prepare(`SELECT (SELECT count(*) FROM case_findings WHERE case_id = cases.id) AS n FROM cases WHERE id = ? AND owner_id = ?`).bind(id, userId).first<number>("n");
  if (kept === null) return missing(c);
  if (kept + rows.length > MOST_FINDINGS) return problem(c, 409, "case_full", `A case holds ${MOST_FINDINGS} findings, and this one has ${kept}. Save fewer, or start another case.`);

  const now = new Date().toISOString();
  // One statement for the whole list, so the number of findings does not change the number of queries.
  const [saved] = await DB.batch([
    DB.prepare(
      `INSERT INTO case_findings (id, case_id, indicator_type, indicator_value, title, value, source_id, source_name, source_url, retrieved_at, raw_json, saved_at)
       SELECT value ->> 'id', ?1, ?3, ?4, value ->> 'title', value ->> 'value', value ->> 'sourceId', value ->> 'sourceName', value ->> 'sourceUrl', value ->> 'retrievedAt', value ->> 'raw', ?5
       FROM json_each(?6) WHERE ?1 = ${OWNED}
       ON CONFLICT (case_id, source_id, indicator_type, indicator_value, title, value, retrieved_at) DO NOTHING`,
    ).bind(id, userId, indicator.type, indicator.value, now, JSON.stringify(rows)),
    DB.prepare(
      `INSERT INTO case_source_runs (id, case_id, indicator_type, indicator_value, source_id, source_name, source_url, status, message, attempted_at)
       SELECT value ->> 'id', ?1, ?3, ?4, value ->> 'sourceId', value ->> 'sourceName', value ->> 'sourceUrl', value ->> 'status', value ->> 'message', value ->> 'attemptedAt'
       FROM json_each(?5) WHERE ?1 = ${OWNED}
       ON CONFLICT (case_id, source_id, indicator_type, indicator_value, attempted_at) DO NOTHING`,
    ).bind(id, userId, indicator.type, indicator.value, JSON.stringify(runs.map((run) => ({ ...run, id: crypto.randomUUID() })))),
  ]);
  // What was already there is not a change.
  const count = saved?.meta.changes ?? 0;
  if (count > 0) await DB.batch([event(DB, id, userId, "saved", { count, indicator: indicator.value }, now), touch(DB, id, userId, now)]);
  return c.json({ saved: count, already: rows.length - count } satisfies z.infer<typeof savedSchema>);
});

caseRoutes.post("/cases/:id/findings/:finding/rating", async (c) => {
  const body = await read(c, ratingSchema);
  if (!body) return problem(c, 400, "invalid_rating", "That rating does not exist.");
  const { reliability, credibility } = body;
  return write(c, (db, id, owner, now) => [
    db.prepare(`UPDATE case_findings SET source_reliability = ?4, info_credibility = ?5, rated_at = ?6 WHERE id = ?3 AND case_id = ${OWNED}`)
      .bind(id, owner, c.req.param("finding"), reliability, credibility, reliability === null && credibility === null ? null : now),
  ]);
});

caseRoutes.post("/cases/:id/findings/:finding/remove", async (c) => {
  const finding = c.req.param("finding");
  return write(c, (db, id, owner, now) => [
    // First, while the finding can still be read. The timeline keeps what was removed.
    db.prepare(
      `INSERT INTO case_events (case_id, kind, detail_json, created_at)
       SELECT case_id, 'removed', json_object('title', title, 'value', substr(value, 1, 200), 'source', source_name), ?4 FROM case_findings WHERE id = ?3 AND case_id = ${OWNED}`,
    ).bind(id, owner, finding, now),
    db.prepare(`DELETE FROM case_findings WHERE id = ?3 AND case_id = ${OWNED}`).bind(id, owner, finding),
  ]);
});

caseRoutes.post("/cases/:id/notes", async (c) => {
  const body = await read(c, noteSchema);
  if (!body) return problem(c, 400, "invalid_note", "A note has 1 to 10,000 characters.");
  const count = await c.env.DB.prepare(`SELECT count(*) AS n FROM case_notes WHERE case_id = ${OWNED}`).bind(c.req.param("id"), c.var.identity.userId).first<number>("n");
  if ((count ?? 0) >= MOST_NOTES) return problem(c, 409, "too_many_notes", `A case holds ${MOST_NOTES} notes. Delete one first.`);
  const finding = body.findingId ?? null;
  return write(c, (db, id, owner, now) => [
    db.prepare(
      `INSERT INTO case_notes (id, case_id, finding_id, body, created_at, updated_at)
       SELECT ?3, ?1, ?4, ?5, ?6, ?6 WHERE ?1 = ${OWNED} AND (?4 IS NULL OR EXISTS (SELECT 1 FROM case_findings WHERE id = ?4 AND case_id = ?1))`,
    ).bind(id, owner, crypto.randomUUID(), finding, body.body, now),
    event(db, id, owner, "noted", {}, now, "AND changes() > 0"),
  ]);
});

caseRoutes.post("/cases/:id/notes/:note", async (c) => {
  const body = await read(c, noteSchema);
  if (!body) return problem(c, 400, "invalid_note", "A note has 1 to 10,000 characters.");
  return write(c, (db, id, owner, now) => [
    db.prepare(`UPDATE case_notes SET body = ?4, updated_at = ?5 WHERE id = ?3 AND case_id = ${OWNED}`).bind(id, owner, c.req.param("note"), body.body, now),
  ]);
});

caseRoutes.post("/cases/:id/notes/:note/delete", (c) =>
  write(c, (db, id, owner, now) => [
    db.prepare(`DELETE FROM case_notes WHERE id = ?3 AND case_id = ${OWNED}`).bind(id, owner, c.req.param("note")),
    event(db, id, owner, "note deleted", {}, now, "AND changes() > 0"),
  ]),
);

/**
 * Runs a change and dates the case. The answer is the same whether a case, or something in it,
 * belongs to someone else or does not exist.
 */
async function write(c: Context<AppEnv>, statements: (db: D1Database, id: string, owner: number, now: string) => D1PreparedStatement[]) {
  const { DB } = c.env;
  const id = c.req.param("id") ?? "";
  const { userId } = c.var.identity;
  if (!(await DB.prepare("SELECT 1 AS found FROM cases WHERE id = ? AND owner_id = ?").bind(id, userId).first())) return missing(c);
  const now = new Date().toISOString();
  const results = await DB.batch([...statements(DB, id, userId, now), touch(DB, id, userId, now)]);
  return (results[0]?.meta.changes ?? 0) > 0 || c.req.path.endsWith("/tags") ? c.body(null, 204) : missing(c);
}

const touch = (db: D1Database, id: string, owner: number, now: string) => db.prepare("UPDATE cases SET updated_at = ? WHERE id = ? AND owner_id = ?").bind(now, id, owner);
const event = (db: D1Database, id: string, owner: number, kind: string, detail: object, now: string, only: "" | "AND changes() > 0" = "") =>
  db.prepare(`INSERT INTO case_events (case_id, kind, detail_json, created_at) SELECT ?1, ?3, ?4, ?5 WHERE ?1 = ${OWNED} ${only}`).bind(id, owner, kind, JSON.stringify(detail), now);

async function read<T>(c: Context<AppEnv>, schema: z.ZodType<T>): Promise<T | undefined> {
  return schema.safeParse(await c.req.json().catch(() => undefined)).data;
}

const missing = (c: Context<AppEnv>) => problem(c, 404, "unknown_case", "That does not exist, or was deleted.");
function problem(c: Context<AppEnv>, status: 400 | 404 | 409 | 413, code: string, message: string) {
  return c.json({ error: { code, message, requestId: c.var.requestId } } satisfies ApiErrorBody, status);
}

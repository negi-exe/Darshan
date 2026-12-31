import { Hono } from "hono";
import { LATEST_MIGRATION, type Session, type SystemStatus } from "../../shared/api";
import type { AppEnv } from "../app";

export const systemRoutes = new Hono<AppEnv>();

systemRoutes.get("/session", (c) => {
  const { email, signInMethod } = c.var.identity;
  return c.json({ email, signInMethod } satisfies Session);
});

systemRoutes.get("/system", async (c) => {
  return c.json({
    checkedAt: new Date().toISOString(),
    database: await databaseStatus(c.env.DB),
  } satisfies SystemStatus);
});

async function databaseStatus(db: D1Database): Promise<SystemStatus["database"]> {
  try {
    const table = await db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'd1_migrations'").first();
    const rows = table
      ? (await db.prepare("SELECT name, applied_at FROM d1_migrations ORDER BY id").all<{ name: string; applied_at: string }>())
          .results
      : [];
    return {
      status: rows.some((row) => row.name === LATEST_MIGRATION) ? "ready" : "behind",
      latestMigration: LATEST_MIGRATION,
      // D1 stores "YYYY-MM-DD HH:MM:SS" in UTC with no zone marker.
      appliedMigrations: rows.map((row) => ({ name: row.name, appliedAt: `${row.applied_at.replace(" ", "T")}Z` })),
    };
  } catch (error) {
    console.error(JSON.stringify({ event: "database_unavailable", error: error instanceof Error ? error.name : "unknown" }));
    return { status: "unavailable", latestMigration: LATEST_MIGRATION, appliedMigrations: [] };
  }
}

import { z } from "zod";

/** The newest file in migrations/. A test fails if this falls behind. */
export const LATEST_MIGRATION = "0004_case_integrity.sql";

export const apiErrorSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    requestId: z.string(),
  }),
});
export type ApiErrorBody = z.infer<typeof apiErrorSchema>;

export const sessionSchema = z.object({
  email: z.string(),
  signInMethod: z.enum(["cloudflare_access", "local_development"]),
});
export type Session = z.infer<typeof sessionSchema>;

export const systemStatusSchema = z.object({
  checkedAt: z.string(),
  database: z.object({
    /** ready: every migration applied. behind: reachable, migrations missing. unavailable: query failed. */
    status: z.enum(["ready", "behind", "unavailable"]),
    latestMigration: z.string(),
    appliedMigrations: z.array(z.object({ name: z.string(), appliedAt: z.string() })),
  }),
});
export type SystemStatus = z.infer<typeof systemStatusSchema>;

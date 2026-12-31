import { z } from "zod";

export const MOST_PASSES = 10;
export const PASS_DAYS = [7, 30, 90] as const;

export const guestName = z.string().trim().toLowerCase().regex(/^[a-z0-9][a-z0-9_-]{1,29}$/);
export const newPassSchema = z.object({ name: guestName, days: z.literal(PASS_DAYS) });
export type NewPass = z.input<typeof newPassSchema>;

export const passSchema = z.object({ id: z.int(), name: z.string(), createdAt: z.string(), expiresAt: z.string(), lastSignInAt: z.string().nullable() });
export type Pass = z.infer<typeof passSchema>;
export const passesSchema = z.object({ passes: z.array(passSchema) });
/** The code is shown once and never stored. */
export const madePassSchema = passesSchema.extend({ name: z.string(), code: z.string() });

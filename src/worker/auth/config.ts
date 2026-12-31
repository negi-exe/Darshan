import { z } from "zod";
import type { Env } from "../env";

export interface Identity {
  /** Numeric GitHub user id. Never changes and is never reused, unlike a username or email. Guests get one from auth/guest.ts. */
  userId: number;
  /** For display only. */
  login: string;
  signInMethod: "github" | "guest" | "local_development";
}

export interface Refusal {
  ok: false;
  status: 400 | 401 | 403 | 503;
  code: string;
  message: string;
  /** Never contains a token, a setting's value or text from GitHub. */
  logReason: string;
}

export type AuthResult = { ok: true; identity: Identity } | Refusal;

export const githubUserId = z
  .string()
  .trim()
  .regex(/^[1-9]\d{0,14}$/)
  .transform(Number);

const configSchema = z.object({
  clientId: z.string().trim().regex(/^[\w.-]{8,100}$/),
  clientSecret: z.string().trim().regex(/^\S{16,255}$/),
  ownerId: githubUserId,
});
export type SignInConfig = z.infer<typeof configSchema>;

/** All settings are needed, even to check an existing session. One missing setting refuses everything. */
export function readConfig(env: Env): { ok: true; config: SignInConfig } | Refusal {
  const parsed = configSchema.safeParse({
    clientId: env.GITHUB_CLIENT_ID,
    clientSecret: env.GITHUB_CLIENT_SECRET,
    ownerId: env.GITHUB_OWNER_ID,
  });
  if (parsed.success) return { ok: true, config: parsed.data };
  const fields = [...new Set(parsed.error.issues.map((issue) => issue.path.join(".")))].join(", ");
  return {
    ok: false,
    status: 503,
    code: "sign_in_not_configured",
    message: "Sign-in is not set up on this deployment, so every request is refused. See the README.",
    logReason: `missing or invalid setting: ${fields}`,
  };
}

export function notOwner(): Refusal {
  return {
    ok: false,
    status: 403,
    code: "not_owner",
    message: "This GitHub account does not have access to Darshan.",
    logReason: "signed-in user is not the owner",
  };
}

export function unavailable(logReason: string): Refusal {
  return {
    ok: false,
    status: 503,
    code: "sign_in_unavailable",
    message: "Your sign-in could not be checked, so the request was refused. Try again shortly.",
    logReason,
  };
}

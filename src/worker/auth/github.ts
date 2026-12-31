import { z } from "zod";
import { unavailable, type Refusal, type SignInConfig } from "./config";

// Documentation: see "GitHub sign-in" in SOURCES.md.
const AUTHORIZE_URL = "https://github.com/login/oauth/authorize";
const TOKEN_URL = "https://github.com/login/oauth/access_token";
const API = "https://api.github.com";
const API_HEADERS = {
  Accept: "application/vnd.github+json",
  "User-Agent": "Darshan",
  "X-GitHub-Api-Version": "2026-03-10",
};
const TIMEOUT_MS = 8_000;

// Apps with expiring tokens also send a refresh token. It is ignored, like every other field.
const tokenSchema = z.object({ access_token: z.string().min(1) });
const errorSchema = z.object({ error: z.string().regex(/^[a-z_]{1,60}$/) });
const userSchema = z.object({ id: z.int().positive(), login: z.string().min(1).max(100) });
export type GitHubUser = z.infer<typeof userSchema>;

export function authorizeUrl(config: SignInConfig, redirectUri: string, state: string, codeChallenge: string): string {
  const url = new URL(AUTHORIZE_URL);
  // No scope: with none, GitHub grants read access to public information only.
  url.search = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: redirectUri,
    state,
    code_challenge: codeChallenge,
    code_challenge_method: "S256",
    allow_signup: "false",
  }).toString();
  return url.href;
}

export async function exchangeCode(
  config: SignInConfig,
  input: { code: string; codeVerifier: string; redirectUri: string },
): Promise<{ ok: true; accessToken: string } | Refusal> {
  const answer = await send(TOKEN_URL, {
    method: "POST",
    headers: { Accept: "application/json", "User-Agent": API_HEADERS["User-Agent"] },
    body: new URLSearchParams({
      client_id: config.clientId,
      client_secret: config.clientSecret,
      code: input.code,
      code_verifier: input.codeVerifier,
      redirect_uri: input.redirectUri,
    }),
  });

  // GitHub describes failures in the body, so look there before the status.
  const failure = errorSchema.safeParse(answer.body);
  if (failure.success) {
    const { error } = failure.data;
    if (error === "bad_verification_code") {
      return {
        ok: false,
        status: 401,
        code: "sign_in_expired",
        message: "That sign-in attempt expired. Sign in again.",
        logReason: "code refused by GitHub: bad_verification_code",
      };
    }
    return unavailable(`code refused by GitHub: ${error}`);
  }
  const token = tokenSchema.safeParse(answer.body);
  if (!answer.ok || !token.success) return unavailable(`unexpected token answer from GitHub: ${answer.status}`);
  return { ok: true, accessToken: token.data.access_token };
}

export async function fetchUser(accessToken: string): Promise<{ ok: true; user: GitHubUser } | Refusal> {
  const answer = await send(`${API}/user`, { headers: { ...API_HEADERS, Authorization: `Bearer ${accessToken}` } });
  const user = userSchema.safeParse(answer.body);
  if (!answer.ok || !user.success) return unavailable(`unexpected user answer from GitHub: ${answer.status}`);
  return { ok: true, user: user.data };
}

/** The token has done its job once the user is known. Nothing is stored, and a failure here does not affect sign-in. */
export async function revokeToken(config: SignInConfig, accessToken: string): Promise<void> {
  const answer = await send(`${API}/applications/${encodeURIComponent(config.clientId)}/token`, {
    method: "DELETE",
    headers: { ...API_HEADERS, Authorization: `Basic ${btoa(`${config.clientId}:${config.clientSecret}`)}` },
    body: JSON.stringify({ access_token: accessToken }),
  });
  if (answer.status !== 204) console.warn(JSON.stringify({ event: "token_not_revoked", status: answer.status }));
}

/** Never throws. Status 0 means GitHub could not be reached. */
async function send(url: string, init: RequestInit): Promise<{ ok: boolean; status: number; body: unknown }> {
  try {
    // A redirect would carry the secret somewhere else, so it is not followed and counts as a failure.
    const response = await fetch(url, { ...init, redirect: "manual", signal: AbortSignal.timeout(TIMEOUT_MS) });
    const text = await response.text();
    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      body = undefined;
    }
    return { ok: response.ok, status: response.status, body };
  } catch {
    return { ok: false, status: 0, body: undefined };
  }
}

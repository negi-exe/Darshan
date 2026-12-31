import { createRemoteJWKSet, errors, jwtVerify, type JWTVerifyGetKey } from "jose";
import { z } from "zod";
import type { Env } from "../env";

export interface Identity {
  email: string;
  signInMethod: "cloudflare_access" | "local_development";
}

export type AuthResult =
  | { ok: true; identity: Identity }
  | { ok: false; status: 401 | 403 | 503; code: string; message: string; logReason: string };

const configSchema = z.object({
  // Pinned to Cloudflare's domain so the signing keys can only come from there.
  teamDomain: z.string().regex(/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/),
  audience: z.string().regex(/^[0-9a-f]{64}$/),
  ownerEmail: z.string().trim().toLowerCase().pipe(z.email()),
});

const claimsSchema = z.object({
  type: z.literal("app"),
  // Service tokens have no email, so they are refused here.
  email: z.string().trim().toLowerCase().pipe(z.email()),
});

const keySets = new Map<string, JWTVerifyGetKey>();

function keySetFor(teamDomain: string): JWTVerifyGetKey {
  let keySet = keySets.get(teamDomain);
  if (!keySet) {
    keySet = createRemoteJWKSet(new URL("/cdn-cgi/access/certs", teamDomain), {
      timeoutDuration: 5_000,
      cacheMaxAge: 60 * 60 * 1_000,
    });
    keySets.set(teamDomain, keySet);
  }
  return keySet;
}

/** For tests: forget the signing keys held in memory. */
export function clearKeyCache(): void {
  keySets.clear();
}

function isBadToken(error: unknown): boolean {
  return (
    error instanceof errors.JWTExpired ||
    error instanceof errors.JWTClaimValidationFailed ||
    error instanceof errors.JWTInvalid ||
    error instanceof errors.JWSInvalid ||
    error instanceof errors.JWSSignatureVerificationFailed ||
    error instanceof errors.JOSEAlgNotAllowed ||
    error instanceof errors.JOSENotSupported ||
    error instanceof errors.JWKSNoMatchingKey
  );
}

/**
 * Checks the token Cloudflare Access adds to each request it lets through.
 * Anything other than a valid token for the owner is refused, including a
 * missing setting or signing keys that cannot be fetched.
 */
export async function verifyAccess(request: Request, env: Env): Promise<AuthResult> {
  const config = configSchema.safeParse({
    teamDomain: env.ACCESS_TEAM_DOMAIN,
    audience: env.ACCESS_AUD,
    ownerEmail: env.OWNER_EMAIL,
  });
  if (!config.success) {
    const fields = [...new Set(config.error.issues.map((issue) => issue.path.join(".")))].join(", ");
    return {
      ok: false,
      status: 503,
      code: "sign_in_not_configured",
      message: "Sign-in is not set up on this deployment, so every request is refused. See the README.",
      logReason: `missing or invalid setting: ${fields}`,
    };
  }

  const token = request.headers.get("cf-access-jwt-assertion");
  if (!token) return unauthenticated("no access token");

  const { teamDomain, audience, ownerEmail } = config.data;
  let payload: unknown;
  try {
    ({ payload } = await jwtVerify(token, keySetFor(teamDomain), {
      issuer: teamDomain,
      audience,
      algorithms: ["RS256"],
      requiredClaims: ["exp", "iat"],
    }));
  } catch (error) {
    if (isBadToken(error)) return unauthenticated(`token refused: ${(error as Error).name}`);
    return {
      ok: false,
      status: 503,
      code: "sign_in_unavailable",
      message: "Your sign-in could not be checked, so the request was refused. Try again shortly.",
      logReason: `signing keys unavailable: ${error instanceof Error ? error.name : "unknown"}`,
    };
  }

  const claims = claimsSchema.safeParse(payload);
  if (!claims.success) return unauthenticated("token is not a user application token");
  if (claims.data.email !== ownerEmail) {
    return {
      ok: false,
      status: 403,
      code: "not_owner",
      message: "This account does not have access to Darshan.",
      logReason: "signed-in user is not the owner",
    };
  }
  return { ok: true, identity: { email: claims.data.email, signInMethod: "cloudflare_access" } };
}

function unauthenticated(logReason: string): AuthResult {
  return {
    ok: false,
    status: 401,
    code: "signed_out",
    message: "Sign in through Cloudflare Access to use Darshan.",
    logReason,
  };
}

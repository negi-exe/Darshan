import { createExecutionContext, waitOnExecutionContext } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { exportJWK, generateKeyPair, SignJWT, type GenerateKeyPairResult, type JWK } from "jose";
import { vi } from "vitest";
import type { Env } from "../../src/worker/env";
import worker from "../../src/worker/index";

export const ORIGIN = "https://darshan.example.workers.dev";
export const TEAM = "https://test-team.cloudflareaccess.com";
export const AUDIENCE = "a".repeat(64);
export const OWNER = "owner@example.com";

const signing = await generateKeyPair("RS256", { extractable: true });
export const publicJwk: JWK = { ...(await exportJWK(signing.publicKey)), kid: "test-key", alg: "RS256", use: "sig" };

export const assetFetch = vi.fn((input: RequestInfo | URL) => {
  const { pathname } = new URL(new Request(input).url);
  if (pathname === "/assets/app-abc123.js") {
    return Promise.resolve(new Response("export {}", { headers: { "content-type": "text/javascript" } }));
  }
  return Promise.resolve(new Response("<!doctype html>", { headers: { "content-type": "text/html; charset=utf-8" } }));
});

export const configured: Env = {
  DB: env.DB,
  ASSETS: { fetch: assetFetch, connect: () => { throw new Error("unused"); } },
  OWNER_EMAIL: OWNER,
  ACCESS_TEAM_DOMAIN: TEAM,
  ACCESS_AUD: AUDIENCE,
};

interface TokenOptions {
  claims?: Record<string, unknown>;
  issuer?: string;
  audience?: string;
  expiresIn?: number;
  key?: GenerateKeyPairResult["privateKey"];
}

export async function token({ claims, issuer = TEAM, audience = AUDIENCE, expiresIn = 300, key = signing.privateKey }: TokenOptions = {}) {
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT({ type: "app", email: OWNER, ...claims })
    .setProtectedHeader({ alg: "RS256", kid: "test-key", typ: "JWT" })
    .setIssuer(issuer)
    .setAudience([audience])
    .setSubject("user-1")
    .setIssuedAt(now - 600)
    .setExpirationTime(now + expiresIn)
    .sign(key);
}

/** Answers requests for the team's signing keys, and nothing else. */
export function serveSigningKeys(respond = () => Response.json({ keys: [publicJwk] })) {
  return vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
    const { href } = new URL(new Request(input).url);
    if (href !== `${TEAM}/cdn-cgi/access/certs`) return Promise.reject(new Error("unexpected outbound request"));
    return Promise.resolve(respond());
  });
}

export async function call(path: string, init: RequestInit<IncomingRequestCfProperties> & { env?: Env; origin?: string } = {}): Promise<Response> {
  const { env: requestEnv = configured, origin = ORIGIN, ...rest } = init;
  const ctx = createExecutionContext();
  const request = new Request(new URL(path, origin), rest);
  const response = await worker.fetch(request, requestEnv, ctx);
  await waitOnExecutionContext(ctx);
  return response;
}

export async function callAsOwner(path: string, init: RequestInit<IncomingRequestCfProperties> & { env?: Env } = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set("cf-access-jwt-assertion", await token());
  return call(path, { ...init, headers });
}

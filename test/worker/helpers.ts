import { createExecutionContext, waitOnExecutionContext } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { vi } from "vitest";
import type { Env } from "../../src/worker/env";
import worker from "../../src/worker/index";

export const ORIGIN = "https://darshan.example.workers.dev";
export const OWNER_ID = 1001;
export const CLIENT_ID = "Ov23test-client";
export const CLIENT_SECRET = "test-client-secret-0123456789";
export const SESSION = "__Host-darshan-session";
export const ATTEMPT = "__Host-darshan-sign-in";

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
  GITHUB_CLIENT_ID: CLIENT_ID,
  GITHUB_CLIENT_SECRET: CLIENT_SECRET,
  GITHUB_OWNER_ID: String(OWNER_ID),
};

const base64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

export async function sha256(text: string): Promise<{ hex: string; base64url: string }> {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
  return { hex: Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join(""), base64url: base64url(bytes) };
}

/** Stores a session directly and returns its cookie value. */
export async function addSession({ userId = OWNER_ID, expiresIn = 3_600 } = {}): Promise<string> {
  const token = base64url(crypto.getRandomValues(new Uint8Array(32)));
  const expires = Date.now() + expiresIn * 1_000;
  await env.DB.prepare("INSERT INTO sessions (token_hash, user_id, login, created_at, expires_at) VALUES (?, ?, 'owner', ?, ?)")
    .bind((await sha256(token)).hex, userId, new Date(expires - 86_400_000).toISOString(), new Date(expires).toISOString())
    .run();
  return token;
}

export async function call(path: string, init: RequestInit<IncomingRequestCfProperties> & { env?: Env; origin?: string } = {}): Promise<Response> {
  const { env: requestEnv = configured, origin = ORIGIN, ...rest } = init;
  const ctx = createExecutionContext();
  const request = new Request(new URL(path, origin), { redirect: "manual", ...rest });
  const response = await worker.fetch(request, requestEnv, ctx);
  await waitOnExecutionContext(ctx);
  return response;
}

export async function callAsOwner(path: string, init: RequestInit<IncomingRequestCfProperties> & { env?: Env } = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set("cookie", `${SESSION}=${await addSession()}`);
  return call(path, { ...init, headers });
}

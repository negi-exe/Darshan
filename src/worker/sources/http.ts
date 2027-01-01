import type { z } from "zod";
import { SourceError, unavailable } from "./types";

/** A generic client name. It must not identify the owner or this site. */
const CLIENT_NAME = "osint-workbench/1.0";
const TIMEOUT_MS = 8_000;
const MAX_BYTES = 512 * 1_024;
const MAX_REDIRECTS = 3;
const DEFAULT_WAIT_MS = 60_000;
const MAX_WAIT_MS = 24 * 60 * 60 * 1_000;

export interface LimitStore {
  /** When this limit next allows a request, if that is in the future. */
  blockedUntil(key: string): Promise<string | null>;
  block(key: string, until: string): Promise<void>;
}

export interface JsonRequest<T> {
  url: string;
  accept: string;
  schema: z.ZodType<T>;
  maxBytes?: number;
  /** May hold a key. A redirect is then refused, so the key goes nowhere else. */
  headers?: Readonly<Record<string, string>>;
  /** Sent as a POST. */
  body?: string;
}
type Extra = Pick<JsonRequest<unknown>, "headers" | "body">;
export type JsonAnswer<T> = { found: true; body: T; url: string } | { found: false; url: string };

export interface SourceClient {
  /** A 404 is `found: false`. Every other failure throws a SourceError. */
  getJson<T>(request: JsonRequest<T>): Promise<JsonAnswer<T>>;
  /** The unread body, for the browser to check. Tries each address in turn while the answer is 404. */
  getStream(urls: readonly string[], headers?: Readonly<Record<string, string>>): Promise<{ body: ReadableStream | null; url: string } | null>;
}

/**
 * The only way a source reaches the internet. Refuses any hostname that is not on
 * the source's fixed list, including after a redirect.
 */
export function createClient(hosts: ReadonlySet<string>, limits: LimitStore, { sleep = wait, timeoutMs = TIMEOUT_MS }: { sleep?: ((ms: number) => Promise<void>) | undefined; timeoutMs?: number | undefined } = {}): SourceClient {
  const checked = new Map<string, Promise<string | null>>();

  async function checkLimit(hostname: string): Promise<void> {
    let blocked = checked.get(hostname);
    if (!blocked) checked.set(hostname, (blocked = limits.blockedUntil(`host:${hostname}`)));
    const until = await blocked;
    if (until) throw rateLimited(until);
  }

  async function request(url: URL, accept: string, { headers, body }: Extra): Promise<Response> {
    let response: Response;
    try {
      response = await fetch(url, {
        ...(body === undefined ? {} : { method: "POST", body }),
        headers: { ...headers, Accept: accept, "User-Agent": CLIENT_NAME, "Digitraffic-User": CLIENT_NAME },
        redirect: "manual",
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      throw unavailable(isTimeout(error) ? `No answer within ${timeoutMs / 1_000} seconds.` : "The source could not be reached.");
    }
    if (response.status === 429) {
      await response.body?.cancel();
      const until = retryTime(waitHeader(response.headers));
      checked.set(url.hostname, Promise.resolve(until));
      await limits.block(`host:${url.hostname}`, until);
      throw rateLimited(until);
    }
    return response;
  }

  async function follow(start: string, accept: string, extra: Extra = {}): Promise<{ response: Response; url: URL }> {
    let url = new URL(start);
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      if (url.protocol !== "https:" || url.port !== "" || url.username !== "" || !hosts.has(url.hostname)) {
        throw unavailable("The source pointed to an address that Darshan does not allow.");
      }
      await checkLimit(url.hostname);
      let response = await request(url, accept, extra);
      if (response.status >= 500) {
        await response.body?.cancel();
        await sleep(200 + Math.random() * 400);
        response = await request(url, accept, extra);
      }
      const location = response.status >= 300 && response.status < 400 ? response.headers.get("location") : null;
      if (location === null) return { response, url };
      await response.body?.cancel();
      if (extra.headers || extra.body !== undefined) throw unavailable("The source pointed to another address, so Darshan stopped.");
      if (!URL.canParse(location, url.href)) throw unavailable("The source sent a redirect that makes no sense.");
      url = new URL(location, url);
    }
    throw unavailable("The source redirected too many times.");
  }

  async function getJson<T>({ url: start, accept, schema, maxBytes = MAX_BYTES, headers, body }: JsonRequest<T>): Promise<JsonAnswer<T>> {
    const { response, url } = await follow(start, accept, { ...(headers ? { headers } : {}), ...(body === undefined ? {} : { body }) });
    if (response.status === 404) {
      await response.body?.cancel();
      return { found: false, url: url.href };
    }
    if (!response.ok) {
      await response.body?.cancel();
      if (headers && (response.status === 401 || response.status === 403)) throw unavailable("The source refused Darshan’s key. It may be mistyped or no longer valid.");
      throw unavailable(`The source answered with status ${response.status}.`);
    }
    const text = await readLimited(response, maxBytes);
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      throw unavailable("The source sent something that is not valid JSON.");
    }
    const parsed = schema.safeParse(json);
    if (!parsed.success) throw unavailable("The source’s answer has an unexpected format. Its service may have changed.");
    return { found: true, body: parsed.data, url: url.href };
  }

  async function getStream(urls: readonly string[], headers?: Readonly<Record<string, string>>) {
    for (const start of urls) {
      const { response, url } = await withAddress(start, () => follow(start, "*/*", headers ? { headers } : {}));
      if (response.ok) return { body: response.body, url: url.href };
      await response.body?.cancel();
      // Google says 400 to a key it does not know.
      if (headers && [400, 401, 403].includes(response.status)) throw new SourceError({ status: "unavailable", message: `The source refused Darshan’s key (status ${response.status}). It may be mistyped or not allowed to use this service, or today’s allowance is used up.`, sourceUrl: start });
      if (response.status !== 404) throw new SourceError({ status: "unavailable", message: `The source answered with status ${response.status}.`, sourceUrl: start });
    }
    return null;
  }

  return { getJson: (request) => withAddress(request.url, () => getJson(request)), getStream };
}

/** Adds the address that was asked to a failure. */
function withAddress<T>(sourceUrl: string, ask: () => Promise<T>): Promise<T> {
  return ask().catch((error: unknown) => {
    throw error instanceof SourceError ? new SourceError({ ...error.failure, sourceUrl }) : error;
  });
}

async function readLimited(response: Response, maxBytes: number): Promise<string> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for await (const chunk of (response.body ?? new ReadableStream()) as ReadableStream<Uint8Array>) {
      size += chunk.byteLength;
      if (size > maxBytes) throw unavailable("The source’s answer is too large to process.");
      chunks.push(chunk);
    }
  } catch (error) {
    if (error instanceof SourceError) throw error;
    throw unavailable(isTimeout(error) ? "The source was too slow to finish its answer." : "The connection was lost partway through the answer.");
  }
  return new Blob(chunks).text();
}

/** The usual header, or the ones that urlscan.io (seconds) and GreyNoise (Unix time) send. */
function waitHeader(headers: Headers): string | null {
  const reset = Number(headers.get("x-ratelimit-reset"));
  return headers.get("retry-after") ?? headers.get("x-rate-limit-reset-after") ?? (reset > 1e9 && reset < 1e10 ? new Date(reset * 1_000).toUTCString() : null);
}

/** Retry-After is either seconds or a date. Nonsense and very long waits are capped. */
export function retryTime(header: string | null, now = Date.now()): string {
  const value = header?.trim() ?? "";
  const asked = /^\d+$/.test(value) ? Number(value) * 1_000 : Date.parse(value) - now;
  const waitMs = Number.isFinite(asked) && asked > 0 ? Math.min(asked, MAX_WAIT_MS) : DEFAULT_WAIT_MS;
  return new Date(now + waitMs).toISOString();
}

function rateLimited(retryAt: string): SourceError {
  return new SourceError({ status: "rate_limited", message: "The source is limiting requests.", retryAt });
}

function isTimeout(error: unknown): boolean {
  return error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

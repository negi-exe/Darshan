import type { z } from "zod";
import { apiErrorSchema } from "../../shared/api";
import type { SearchId } from "../../shared/map";

export type ApiFailure = "signed_out" | "offline" | "refused" | "server" | "unexpected_response";

export class ApiError extends Error {
  override readonly name = "ApiError";
  constructor(
    readonly kind: ApiFailure,
    message: string,
    readonly requestId?: string,
  ) {
    super(message);
  }
}

const SIGNED_OUT = "Your session has ended. Reload the page to sign in again.";

/** Reads from our own API and checks the shape of the answer. */
export async function apiGet<T>(path: `/api/${string}`, schema: z.ZodType<T>, signal?: AbortSignal): Promise<T> {
  return readBody(await send(path, "GET", { signal }), schema);
}

/** Asks a question whose subject must stay out of the address. */
export async function apiAsk<T>(path: `/api/${string}`, body: unknown, schema: z.ZodType<T>, signal?: AbortSignal): Promise<T> {
  return readBody(await send(path, "POST", { signal, body }), schema);
}

async function readBody<T>(response: Response, schema: z.ZodType<T>): Promise<T> {
  const result = schema.safeParse(await response.json().catch(() => undefined));
  if (!result.success) {
    throw new ApiError("unexpected_response", "The server sent an answer this page does not understand. Reload to get the latest version.");
  }
  return result.data;
}

/** Reads a map feed: other people's data, passed through unread. The caller must check it. */
export async function apiFeed(path: `/api/map/${string}`, signal?: AbortSignal): Promise<Response> {
  return send(path, "GET", { signal });
}

/** Asks a search source. The text goes in the body, so it stays out of addresses and logs. */
export async function apiSearch(source: SearchId, text: string, signal?: AbortSignal): Promise<Response> {
  return send(`/api/search/${source}`, "POST", { signal, body: { text } });
}

/** Reads a file that ships with the app. */
export async function ownFile(path: `/map/${string}`, signal?: AbortSignal): Promise<Response> {
  return send(path, "GET", { signal });
}

/**
 * Wikipedia, asked straight from this browser. It lets a browser ask 200 times a minute, but a server
 * that does not say who runs it only 10. The titles are Darshan's own or a public trend, never typed.
 */
async function wikipedia(query: Record<string, string>, signal?: AbortSignal): Promise<Response> {
  const url = new URL("https://en.wikipedia.org/w/api.php");
  url.search = new URLSearchParams({ action: "query", ...query, format: "json", formatversion: "2", origin: "*", maxage: "21600", smaxage: "21600" }).toString();
  let response: Response;
  try {
    response = await fetch(url, { credentials: "omit", referrerPolicy: "no-referrer", signal: signal ?? null });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new ApiError("offline", "Wikipedia could not be reached.");
  }
  if (response.status === 429) throw new ApiError("server", "Wikipedia is limiting requests from your connection. Try again in a minute.");
  if (!response.ok) throw new ApiError("server", `Wikipedia answered with status ${response.status}.`);
  return response;
}

/** The text of the war map pages listed in map/wars.ts. */
export const wikipediaPages = (titles: readonly string[], signal?: AbortSignal) =>
  wikipedia({ prop: "revisions", rvprop: "ids|timestamp|content", rvslots: "main", titles: titles.join("|") }, signal);
/** Older versions of those pages, by their ids. */
export const wikipediaVersions = (ids: readonly number[], signal?: AbortSignal) =>
  wikipedia({ prop: "revisions", rvprop: "ids|timestamp|content", rvslots: "main", revids: ids.join("|") }, signal);
/** The categories of up to 50 articles. Long answers continue from the marker in the last one. */
export const wikipediaCategories = (titles: readonly string[], from: Record<string, string>, signal?: AbortSignal) =>
  wikipedia({ prop: "categories", clshow: "!hidden", cllimit: "500", redirects: "1", titles: titles.join("|"), ...from }, signal);

/** What up to 50 articles are about, in a few words each. */
export const wikipediaDescriptions = (titles: readonly string[], signal?: AbortSignal) =>
  wikipedia({ prop: "pageprops", ppprop: "wikibase-shortdesc", redirects: "1", titles: titles.join("|") }, signal);

/** Sends a change that has no answer beyond "done". */
export async function apiPost(path: `/api/${string}`, body?: unknown): Promise<void> {
  await send(path, "POST", { body });
}

/** Returns a successful response, or throws an ApiError that says what went wrong. */
async function send(path: `/${string}`, method: "GET" | "POST", { signal, body }: { signal?: AbortSignal | undefined; body?: unknown } = {}): Promise<Response> {
  let response: Response;
  try {
    // Our API never redirects, so a redirect comes from something in front of it.
    response = await fetch(path, {
      method,
      redirect: "manual",
      headers: { Accept: "application/json", ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
      body: body === undefined ? null : JSON.stringify(body),
      signal: signal ?? null,
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new ApiError("offline", "Darshan could not be reached. Check your connection and try again.");
  }
  if (response.type === "opaqueredirect" || response.status === 401) throw new ApiError("signed_out", SIGNED_OUT);

  if (!response.ok) {
    const parsed = apiErrorSchema.safeParse(await response.json().catch(() => undefined));
    const kind = response.status < 500 ? "refused" : "server";
    if (!parsed.success) throw new ApiError(kind, `The server answered with status ${response.status}.`);
    throw new ApiError(kind, parsed.data.error.message, parsed.data.error.requestId);
  }
  return response;
}

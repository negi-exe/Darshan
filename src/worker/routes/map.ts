import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { ApiErrorBody } from "../../shared/api";
import type { SourceFailure } from "../../shared/lookup";
import { FEED_IDS, RETRIEVED_AT_HEADER, SEARCH_IDS, searchRequestSchema, SOURCE_URL_HEADER } from "../../shared/map";
import type { AppEnv } from "../app";
import { FEEDS } from "../map/feeds";
import { SEARCHES } from "../map/search";
import { cleanKey } from "../sources/run";
import { createClient } from "../sources/http";
import { countLookup, limitStore, recordOutcome } from "../sources/store";
import { SourceError } from "../sources/types";

export const mapRoutes = new Hono<AppEnv>();

/**
 * Passes a feed through without reading it. Some are megabytes, and the free plan
 * allows 10 ms of CPU, so the browser parses and checks them.
 */
mapRoutes.get("/map/:feed", async (c) => {
  const id = FEED_IDS.find((name) => name === c.req.param("feed"));
  if (!id) return problem(c, 404, "unknown_feed", "There is no such map feed.");
  const now = new Date();
  const feed = FEEDS[id];
  const sent = Object.entries(c.req.query());
  const choice = feed.choice ? c.req.query(feed.choice.name) : undefined;
  const allowed = choice === undefined ? sent.length === 0 && !feed.choice?.required : sent.length === 1 && feed.choice?.allows(choice, now);
  if (!allowed) return problem(c, 400, "invalid_choice", "That part of the feed is not available. Reload the page.");
  const key = feed.key && cleanKey(c.env[feed.key.secret]);
  if (feed.key && c.var.identity.signInMethod === "guest") return problem(c, 403, "owner_only", "This is not part of a guest pass.");
  if (feed.key && !key) return problem(c, 503, "not_set_up", "This needs a free key that has not been added. The README says how.");
  return pass(c, { ...(feed.key && key ? { headers: { [feed.key.header]: key } } : {}), id, name: `map-${id}`, hosts: feed.hosts, urls: feed.urls(now, choice), contentType: feed.contentType, cache: `private, max-age=${feed.maxAgeSeconds}`, optional: (id === "reports" || id === "headlines") && choice !== undefined }, now);
});

// The text is in the body, so it cannot end up in a request log.
mapRoutes.post(
  "/search/:source",
  bodyLimit({ maxSize: 4 * 1_024, onError: (c) => problem(c as Context<AppEnv>, 413, "too_large", "That request is too large.") }),
  async (c) => {
    const id = SEARCH_IDS.find((name) => name === c.req.param("source"));
    if (!id) return problem(c, 404, "unknown_source", "There is no such search.");
    const body = searchRequestSchema.safeParse(await c.req.json().catch(() => undefined));
    const now = new Date();
    const url = body.success ? SEARCHES[id](body.data.text, now) : null;
    if (!url) return problem(c, 400, "invalid_request", "That search is not in a form this source accepts.");
    return pass(c, { id, name: `search-${id}`, hosts: new Set([new URL(SEARCHES[id]("0,0", now) ?? url).hostname]), urls: [url], contentType: "application/json", cache: "no-store" }, now);
  },
);

interface Pass {
  id: string;
  /** For the usage counts. */
  name: string;
  hosts: ReadonlySet<string>;
  urls: string[];
  contentType: string;
  cache: string;
  headers?: Readonly<Record<string, string>>;
  /** A missing file is normal, and answered with 204. */
  optional?: boolean;
}
async function pass(c: Context<AppEnv>, { id, name, hosts, urls, contentType, cache, headers, optional }: Pass, now: Date): Promise<Response> {
  if (await countLookup(c.env.DB, c.var.identity.userId, now)) {
    return problem(c, 429, "too_many_lookups", "Too many requests in the last minute. Wait a minute and try again.");
  }

  const record = (outcome: SourceFailure | { status: "ok" }) => {
    const row = outcome.status === "ok" ? { status: "ok" as const, findings: [], retrievedAt: now.toISOString(), sourceUrl: "", warnings: [], notes: [] } : outcome;
    c.executionCtx.waitUntil(c.env.DB.batch(recordOutcome(c.env.DB, name, row, Date.now() - now.getTime(), now)).catch(() => undefined));
    console.log(JSON.stringify({ event: "map_feed", feed: id, status: outcome.status, ms: Date.now() - now.getTime() }));
  };
  try {
    const found = await createClient(hosts, limitStore(c.env.DB)).getStream(urls, headers);
    if (!found) {
      if (optional) {
        // Not published yet, or skipped by GDELT. The page counts these and says so.
        c.header("Cache-Control", "private, max-age=120");
        return c.body(null, 204);
      }
      throw new SourceError({ status: "unavailable", message: "The source has not published a recent file." });
    }
    record({ status: "ok" });
    return new Response(found.body, {
      headers: {
        "Content-Type": contentType,
        "Cache-Control": cache,
        [SOURCE_URL_HEADER]: found.url,
        [RETRIEVED_AT_HEADER]: now.toISOString(),
      },
    });
  } catch (error) {
    if (!(error instanceof SourceError)) throw error;
    record(error.failure);
    const { message, retryAt } = error.failure;
    return error.failure.status === "rate_limited"
      ? problem(c, 503, "source_rate_limited", `${message}${retryAt ? ` It can be asked again at ${retryAt.slice(11, 16)} UTC.` : ""}`)
      : problem(c, 502, "source_unavailable", message);
  }
}

function problem(c: Context<AppEnv>, status: 400 | 403 | 404 | 413 | 429 | 502 | 503, code: string, message: string) {
  return c.json({ error: { code, message, requestId: c.var.requestId } } satisfies ApiErrorBody, status);
}

import { Hono, type Context } from "hono";
import type { ApiErrorBody } from "../../shared/api";
import type { SourceFailure } from "../../shared/lookup";
import { FEED_IDS, RETRIEVED_AT_HEADER, SOURCE_URL_HEADER } from "../../shared/map";
import type { AppEnv } from "../app";
import { FEEDS } from "../map/feeds";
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
  if (await countLookup(c.env.DB, c.var.identity.userId, now)) {
    return problem(c, 429, "too_many_lookups", "Too many requests in the last minute. Wait a minute and try again.");
  }

  const record = (outcome: SourceFailure | { status: "ok" }) => {
    const row = outcome.status === "ok" ? { status: "ok" as const, findings: [], retrievedAt: now.toISOString(), sourceUrl: "", warnings: [], notes: [] } : outcome;
    c.executionCtx.waitUntil(c.env.DB.batch(recordOutcome(c.env.DB, `map-${id}`, row, Date.now() - now.getTime(), now)).catch(() => undefined));
    console.log(JSON.stringify({ event: "map_feed", feed: id, status: outcome.status, ms: Date.now() - now.getTime() }));
  };
  try {
    const found = await createClient(feed.hosts, limitStore(c.env.DB)).getStream(feed.urls(now, choice));
    if (!found) {
      if (id === "reports" && choice !== undefined) {
        // Not published yet, or skipped by GDELT. The page counts these and says so.
        c.header("Cache-Control", "private, max-age=120");
        return c.body(null, 204);
      }
      throw new SourceError({ status: "unavailable", message: "The source has not published a recent file." });
    }
    record({ status: "ok" });
    return new Response(found.body, {
      headers: {
        "Content-Type": feed.contentType,
        "Cache-Control": `private, max-age=${feed.maxAgeSeconds}`,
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
});

function problem(c: Context<AppEnv>, status: 400 | 404 | 429 | 502 | 503, code: string, message: string) {
  return c.json({ error: { code, message, requestId: c.var.requestId } } satisfies ApiErrorBody, status);
}

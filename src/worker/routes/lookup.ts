import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { ApiErrorBody } from "../../shared/api";
import { detectIndicator } from "../../shared/indicator";
import { covers, lookupRequestSchema, type LookupResponse, type sourceListSchema } from "../../shared/lookup";
import type { AppEnv } from "../app";
import type { Identity } from "../auth/config";
import { findSource, SOURCES } from "../sources/registry";
import { isConfigured, runLookup } from "../sources/run";
import { countLookup } from "../sources/store";
import type { SourceAdapter } from "../sources/types";
import type { z } from "zod";

export const lookupRoutes = new Hono<AppEnv>();

lookupRoutes.get("/sources", (c) =>
  c.json({
    sources: SOURCES.filter((source) => mayUse(source, c.var.identity)).map((source) => ({
      id: source.id,
      name: source.name,
      description: source.description,
      accepts: [...source.accepts],
      ...(source.forms ? { forms: [...source.forms] } : {}),
      configured: isConfigured(source, c.env),
      manualOnly: source.manualOnly ?? false,
      ...(source.fallbackFor ? { fallbackFor: source.fallbackFor } : {}),
      termsUrl: source.termsUrl,
      linksOpen: source.linksOpen,
    })),
  } satisfies z.infer<typeof sourceListSchema>),
);

// The indicator is in the body, never the address, so it cannot end up in a request log.
lookupRoutes.post(
  "/lookup/:source",
  bodyLimit({ maxSize: 16 * 1_024, onError: (c) => c.json(problem(c.get("requestId") as string, "too_large", "That request is too large."), 413) }),
  async (c) => {
    const { requestId, identity } = c.var;
    const source = findSource(c.req.param("source"));
    if (!source || !mayUse(source, identity)) return c.json(problem(requestId, "unknown_source", "There is no such source."), 404);

    const body = lookupRequestSchema.safeParse(await c.req.json().catch(() => undefined));
    if (!body.success) return c.json(problem(requestId, "invalid_request", "The request has the wrong format. Reload the page and try again."), 400);
    // Checked again here, because the browser's own check can be skipped.
    const { indicator } = body.data;
    const detected = detectIndicator(indicator.value);
    if (!detected.ok) return c.json(problem(requestId, "invalid_indicator", detected.message), 400);
    if (detected.indicator.type !== indicator.type || detected.indicator.value !== indicator.value) {
      return c.json(problem(requestId, "invalid_indicator", "Search for that again. It was not in its standard form."), 400);
    }
    if (!covers(source, indicator)) {
      return c.json(problem(requestId, "not_accepted", `${source.name} does not cover this kind of search.`), 400);
    }

    const retryAt = await countLookup(c.env.DB, identity.userId, new Date());
    if (retryAt) {
      c.header("Retry-After", String(Math.max(1, Math.ceil((Date.parse(retryAt) - Date.now()) / 1_000))));
      return c.json(problem(requestId, "too_many_lookups", "Too many lookups in the last minute. Wait a minute and try again."), 429);
    }

    const started = Date.now();
    const result: LookupResponse = await runLookup(source, indicator, c.env, (promise) => { c.executionCtx.waitUntil(promise); });
    console.log(
      JSON.stringify({
        event: "lookup",
        requestId,
        source: source.id,
        status: result.status,
        cached: "cached" in result && result.cached,
        stale: "stale" in result && result.stale !== null,
        ms: Date.now() - started,
      }),
    );
    return c.json(result);
  },
);

const mayUse = ({ ownerOnly }: SourceAdapter, { signInMethod }: Identity) => !ownerOnly || signInMethod !== "guest";

function problem(requestId: string, code: string, message: string): ApiErrorBody {
  return { error: { code, message, requestId } };
}

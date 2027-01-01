import type { Indicator } from "../../shared/indicator";
import type { LookupResponse, SourceAnswer, SourceFailure } from "../../shared/lookup";
import type { Env } from "../env";
import { createClient } from "./http";
import { claimTurn, limitStore, readCache, recordOutcome, writeCache, type CachedAnswer } from "./store";
import { SourceError, type SourceAdapter, type SourceResult } from "./types";

export function isConfigured(adapter: SourceAdapter, env: Env): boolean {
  return adapter.requiresKey === undefined || readKey(adapter, env) !== undefined;
}

export function readKey({ requiresKey, usesKey }: SourceAdapter, env: Env): string | undefined {
  const name = requiresKey ?? usesKey;
  return name && cleanKey(env[name]);
}

/** Anything that cannot go in a header, such as a stray Ctrl+V, counts as no key. */
export function cleanKey(saved: string | undefined): string | undefined {
  const value = saved?.trim();
  return value && /^[\x21-\x7e]{8,200}$/.test(value) ? value : undefined;
}

/**
 * Cache, then the source, then an expired cache row if the source failed.
 * Never throws for a source's failure. D1 being down does not stop a lookup, apart
 * from sources with a minimum gap, which cannot be used safely without it.
 */
export async function runLookup(
  adapter: SourceAdapter,
  input: Indicator,
  env: Env,
  waitUntil: (promise: Promise<unknown>) => void,
): Promise<LookupResponse> {
  if (!isConfigured(adapter, env)) return { status: "not_configured", message: "This source needs a free key that has not been added." };

  const started = new Date();
  const cached = await readCache(env.DB, adapter.id, input, started).catch(logStorageError<CachedAnswer | null>("cache_read", null));
  if (cached?.fresh) return { ...cached.answer, cached: true, stale: null };

  let result: SourceResult;
  let asked = true;
  if (adapter.minIntervalMs > 0) {
    const turn = await claimTurn(env.DB, adapter.id, adapter.minIntervalMs, started);
    asked = turn.ok;
    result = turn.ok
      ? await ask(adapter, input, env)
      : { status: "rate_limited", message: "Darshan is spacing out requests to this source.", retryAt: turn.retryAt };
  } else {
    result = await ask(adapter, input, env);
  }

  // Only what the source itself did counts for its health.
  const writes = !asked || result.status === "not_configured" ? [] : recordOutcome(env.DB, adapter.id, result, Date.now() - started.getTime(), started);
  // An answer with parts missing is not kept, so the next look can fill them in.
  if (isAnswer(result) && result.warnings.length === 0) writes.push(writeCache(env.DB, adapter.id, input, result, adapter.cacheTtlSeconds));
  if (writes.length > 0) waitUntil(env.DB.batch(writes).catch(logStorageError("lookup_write", [])));

  if (isAnswer(result)) return { ...result, cached: false, stale: null };
  return cached ? { ...cached.answer, cached: true, stale: result } : result;
}

async function ask(adapter: SourceAdapter, input: Indicator, env: Env): Promise<SourceResult> {
  try {
    return await adapter.lookup(input, { client: createClient(adapter.hosts, limitStore(env.DB), { timeoutMs: adapter.timeoutMs }), now: () => new Date(), key: readKey(adapter, env) });
  } catch (error) {
    if (error instanceof SourceError) return error.failure;
    // Only the type: the message can quote the source or the search.
    console.error(JSON.stringify({ event: "adapter_error", source: adapter.id, error: error instanceof Error ? error.name : "unknown" }));
    return { status: "unavailable", message: "Darshan could not process this source’s answer." };
  }
}

function isAnswer(result: SourceAnswer | SourceFailure): result is SourceAnswer {
  return result.status === "ok" || result.status === "empty";
}

function logStorageError<T>(event: string, fallback: T) {
  return (error: unknown): T => {
    console.error(JSON.stringify({ event, error: error instanceof Error ? error.name : "unknown" }));
    return fallback;
  };
}

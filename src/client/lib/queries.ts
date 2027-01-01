import { QueryClient, queryOptions } from "@tanstack/react-query";
import { sessionSchema, systemStatusSchema } from "../../shared/api";
import type { Indicator } from "../../shared/indicator";
import { sourceHealthSchema } from "../../shared/health";
import { lookupResponseSchema, sourceListSchema } from "../../shared/lookup";
import { loadQuotes } from "../monitor/data";
import { parsePlaces } from "../find/suggest";
import { aiInfoSchema } from "../../shared/map";
import { readFeed } from "../map/read";
import { ApiError, apiAsk, apiGet, ownFile } from "./api";

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Only failures that a second attempt could fix.
      retry: (count, error) => count < 1 && error instanceof ApiError && (error.kind === "offline" || error.kind === "server"),
      refetchOnWindowFocus: false,
    },
  },
});

/** Prices for the strip, the panels and the charts. One pair of requests serves them all. */
export const quotesQuery = queryOptions({
  queryKey: ["quotes"],
  queryFn: ({ signal }) => loadQuotes(signal),
  staleTime: 15_000,
  refetchInterval: 20_000,
  refetchOnWindowFocus: true,
  retry: false,
});

/** Countries, for suggestions. */
export const placesQuery = queryOptions({
  queryKey: ["places"],
  queryFn: async ({ signal }) => parsePlaces(await readFeed(await ownFile("/map/sites.json", signal))),
  staleTime: Infinity,
});

export const aiQuery = queryOptions({
  queryKey: ["ai"],
  queryFn: ({ signal }) => apiGet("/api/briefing", aiInfoSchema, signal),
  staleTime: Infinity,
});

export const sessionQuery = queryOptions({
  queryKey: ["session"],
  queryFn: ({ signal }) => apiGet("/api/session", sessionSchema, signal),
  staleTime: Infinity,
});

export const systemQuery = queryOptions({
  queryKey: ["system"],
  queryFn: ({ signal }) => apiGet("/api/system", systemStatusSchema, signal),
});

export const healthQuery = queryOptions({
  queryKey: ["source-health"],
  queryFn: ({ signal }) => apiGet("/api/source-health", sourceHealthSchema, signal),
});

export const sourcesQuery = queryOptions({
  queryKey: ["sources"],
  queryFn: ({ signal }) => apiGet("/api/sources", sourceListSchema, signal),
  staleTime: Infinity,
});

export const lookupQuery = (sourceId: string, indicator: Indicator) =>
  queryOptions({
    queryKey: ["lookup", sourceId, indicator.type, indicator.value],
    queryFn: ({ signal }) => apiAsk(`/api/lookup/${encodeURIComponent(sourceId)}`, { indicator }, lookupResponseSchema, signal),
    // The Worker already retries and caches. Going back to a result must not ask the source again.
    retry: false,
    staleTime: 5 * 60_000,
  });

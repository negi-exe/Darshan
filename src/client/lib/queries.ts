import { QueryClient, queryOptions } from "@tanstack/react-query";
import { sessionSchema, systemStatusSchema } from "../../shared/api";
import type { Indicator } from "../../shared/indicator";
import { lookupResponseSchema, sourceListSchema } from "../../shared/lookup";
import { ApiError, apiAsk, apiGet } from "./api";

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Only failures that a second attempt could fix.
      retry: (count, error) => count < 1 && error instanceof ApiError && (error.kind === "offline" || error.kind === "server"),
      refetchOnWindowFocus: false,
    },
  },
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

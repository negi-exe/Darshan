import { queryOptions, useQuery } from "@tanstack/react-query";
import type { PanelState, PanelView } from "./panels";

/** Data that refreshes by itself while it is on the screen. */
export function live<T>(key: string, minutes: number, load: (signal: AbortSignal) => Promise<T>) {
  return queryOptions({
    queryKey: ["panel", key],
    queryFn: ({ signal }) => load(signal),
    staleTime: minutes * 60_000,
    refetchInterval: minutes * 60_000,
    refetchOnWindowFocus: true,
    retry: false,
  });
}
/** Ties what a panel loads to how it is shown, without losing the type in between. */
export function source<T>(options: ReturnType<typeof live<T>>, show: (value: T) => PanelView): () => PanelState {
  return function useData() {
    const query = useQuery(options);
    return { view: query.data === undefined ? undefined : show(query.data), error: query.error, isFetching: query.isFetching, updatedAt: query.dataUpdatedAt, retry: () => void query.refetch() };
  };
}

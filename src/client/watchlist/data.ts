import { queryOptions, useMutation, useQuery } from "@tanstack/react-query";
import type { Indicator } from "../../shared/indicator";
import { checksFor, watchlistSchema, type CheckKind, type Watchlist } from "../../shared/watchlist";
import { useOwner } from "../guests/guests";
import { apiAsk, apiGet } from "../lib/api";
import { queryClient } from "../lib/queries";
import { toggleWatched, watched, type Link } from "../lib/saved";

/** The owner's list, kept on the server. A guest's stays in their browser, in lib/saved.ts. */
export const watchlistQuery = queryOptions({
  queryKey: ["watchlist"],
  queryFn: ({ signal }) => apiGet("/api/watchlist", watchlistSchema, signal),
  staleTime: 60_000,
  refetchInterval: 5 * 60_000,
  refetchIntervalInBackground: true,
  retry: false,
});

async function change(path: `/api/watchlist/${string}`, body?: unknown): Promise<Watchlist> {
  const list = await apiAsk(path, body, watchlistSchema);
  // An older answer still on its way must not undo this one.
  await queryClient.cancelQueries({ queryKey: watchlistQuery.queryKey });
  queryClient.setQueryData(watchlistQuery.queryKey, list);
  return list;
}

const same = (a: Indicator, b: Indicator) => a.type === b.type && a.value === b.value;
export const findItem = (list: Watchlist | undefined, indicator: Indicator) => list?.items.find((item) => same(item.indicator, indicator));

/** Adds it and makes the first checks, so that the next ones have something to compare with. */
export async function watchIndicator(indicator: Indicator): Promise<void> {
  const item = findItem(await change("/api/watchlist/items", { indicator }), indicator);
  if (item) await checkItem(item.id, checksFor(indicator.type));
}
/** One source at a time. */
export async function checkItem(id: string, kinds: readonly CheckKind[]): Promise<void> {
  for (const kind of kinds) await change(`/api/watchlist/items/${id}/check/${kind}`);
}
export const removeItem = (id: string) => change(`/api/watchlist/items/${id}/delete`);
export const markChangesSeen = () => change("/api/watchlist/seen");

/** Moves what this browser still holds to the server. It is deleted here only once it is there. */
export async function moveLinks(links: readonly Link[]): Promise<void> {
  await change("/api/watchlist/links", { links });
  const moved = new Set(links.map(({ to }) => to));
  watched.write(watched.read().filter(({ to }) => !moved.has(to)));
}

/** Pages on the watchlist, for the owner or a guest. */
export function useLinks() {
  const owner = useOwner();
  const here = watched.use();
  const { data } = useQuery({ ...watchlistQuery, enabled: owner });
  const there = data?.links ?? [];
  const links = owner ? [...there, ...here.filter(({ to }) => !there.some((link) => link.to === to))] : here;
  const toggle = useMutation({
    mutationFn: async (link: Link) => {
      if (!owner) { toggleWatched(link); return; }
      const on = links.some(({ to }) => to === link.to);
      if (here.some(({ to }) => to === link.to)) toggleWatched(link);
      await change(on ? "/api/watchlist/links/delete" : "/api/watchlist/links", on ? { to: link.to } : { links: [link] });
    },
  });
  return { links, toggle, ready: !owner || data !== undefined };
}

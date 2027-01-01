import { useSyncExternalStore } from "react";
import { z } from "zod";

/** Lists kept in this browser. Recent searches stay here. Pages to watch do so only for guests: the owner's move to the server. */
export interface Link {
  title: string;
  to: string;
}
const schema = z.array(z.object({ title: z.string().max(120), to: z.string().max(2_100).startsWith("/") }));

function list(key: string, most: number) {
  const listeners = new Set<() => void>();
  let kept: Link[] | undefined;
  const read = (): Link[] => {
    if (kept) return kept;
    try {
      kept = schema.catch([]).parse(JSON.parse(localStorage.getItem(key) ?? "[]"));
    } catch {
      kept = [];
    }
    return kept;
  };
  const write = (next: Link[]) => {
    kept = next.slice(0, most);
    try {
      localStorage.setItem(key, JSON.stringify(kept));
    } catch {
      // Storage can be blocked. The list then lasts until the page is closed.
    }
    listeners.forEach((notify) => { notify(); });
  };
  // Another tab may have changed it.
  const changedElsewhere = (event: StorageEvent) => {
    if (event.key !== key) return;
    kept = undefined;
    listeners.forEach((notify) => { notify(); });
  };
  const subscribe = (notify: () => void) => {
    if (listeners.size === 0) window.addEventListener("storage", changedElsewhere);
    listeners.add(notify);
    return () => {
      listeners.delete(notify);
      if (listeners.size === 0) window.removeEventListener("storage", changedElsewhere);
    };
  };
  return {
    read, write,
    use: function useList() { return useSyncExternalStore(subscribe, read); },
  };
}

export const recent = list("darshan-recent", 8);
export const watched = list("darshan-watchlist", 60);

export function remember(link: Link): void {
  recent.write([link, ...recent.read().filter(({ to }) => to !== link.to)]);
}
export function toggleWatched(link: Link): void {
  const now = watched.read();
  watched.write(now.some(({ to }) => to === link.to) ? now.filter(({ to }) => to !== link.to) : [...now, link]);
}

import { queryOptions } from "@tanstack/react-query";
import { archiveSchema, coverageSchema, savedSchema, sliceOfList, type ArchiveRequest, type Headline } from "../../shared/headlines";
import { apiAsk, apiFeed, apiGet } from "../lib/api";
import { queryClient } from "../lib/queries";
import { parseHeadlines, type MapItem } from "../map/parse";
import { readFeed } from "../map/read";

export const coverageQuery = queryOptions({ queryKey: ["archive"], queryFn: ({ signal }) => apiGet("/api/headlines", coverageSchema, signal), staleTime: 60_000 });
export const archiveQuery = (request: ArchiveRequest) => queryOptions({ queryKey: ["archive", "search", request], queryFn: ({ signal }) => apiAsk("/api/headlines/search", request, archiveSchema, signal), staleTime: 5 * 60_000 });

const text = (value: unknown) => (typeof value === "string" ? value : "");
/** What GDELT gave for each headline, without what this app added. */
export const toSave = (items: readonly MapItem[]): Headline[] => items.map(({ raw }) => {
  const { title, url, outletName, date } = raw as Record<string, unknown>;
  return { title: text(title).trim().slice(0, 500), url: text(url), outlet: text(outletName).slice(0, 200), date: text(date).slice(0, 40) };
});

const save = (slice: string, retrievedAt: string, items: readonly MapItem[], signal?: AbortSignal) => apiAsk("/api/headlines", { slice, retrievedAt, items: toSave(items) }, savedSchema, signal);

/** Saves the headlines on screen. One quarter-hour is saved once. */
export function saveQuery(items: readonly MapItem[]) {
  const [first] = items;
  const slice = first ? sliceOfList(first.sourceUrl) : null;
  return queryOptions({
    queryKey: ["archive-save", slice],
    queryFn: async ({ signal }) => {
      if (!slice || !first) return { saved: false, alerts: 0 };
      const answer = await save(slice, first.retrievedAt, items, signal);
      if (answer.saved) void queryClient.invalidateQueries({ queryKey: coverageQuery.queryKey });
      if (answer.alerts > 0) void queryClient.invalidateQueries({ queryKey: ["alerts"] });
      return answer;
    },
    enabled: slice !== null,
    staleTime: Infinity,
  });
}

/** Fetches and saves one quarter-hour that was missed. GDELT keeps its old files. */
export async function fillGap(slice: string, signal: AbortSignal): Promise<"saved" | "missing"> {
  const response = await apiFeed(`/api/map/headlines?slice=${slice}`, signal);
  if (response.status === 204) return "missing";
  const file = await readFeed(response);
  await save(slice, file.retrievedAt, parseHeadlines(file).items, signal);
  return "saved";
}

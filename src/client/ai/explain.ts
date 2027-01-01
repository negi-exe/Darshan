import { queryOptions, useQuery } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";
import { z } from "zod";
import { briefingSchema, type Briefing, type BriefingRequest } from "../../shared/map";
import { useOwner } from "../guests/guests";
import { apiAsk } from "../lib/api";
import { aiQuery } from "../lib/queries";
import type { MapItem } from "../map/parse";
import type { Row } from "../monitor/data";
import type { Panel } from "../monitor/panels";

/** One thing the AI was given, kept with its answer so that every number still leads somewhere. */
const givenSchema = z.object({ id: z.string(), title: z.string(), link: z.string().optional(), sourceUrl: z.string(), retrievedAt: z.string() });
export type Given = z.infer<typeof givenSchema>;
const explainedSchema = z.object({ answer: briefingSchema, items: z.array(givenSchema) });
export type Explained = z.infer<typeof explainedSchema>;
export interface Entry extends Given {
  /** What the AI reads. */
  text: string;
}

/** How long an explanation is kept before a new one is written. */
const KEEP_MS = 2 * 3_600_000;
/** Explanations stop writing themselves here, so some are left for the analyst's own questions. */
const RESERVE = 10;

// In this browser only, so that opening a page again costs nothing. Only the newest answer of each
// kind is kept and old ones are deleted, so no topic is followed over time.
const KEY = "darshan-explained";
const storeSchema = z.record(z.string(), explainedSchema);
export function readKept(now = Date.now()): Record<string, Explained> {
  try {
    const kept = storeSchema.parse(JSON.parse(localStorage.getItem(KEY) ?? "{}"));
    return Object.fromEntries(Object.entries(kept).filter(([, { answer }]) => now - Date.parse(answer.writtenAt) < KEEP_MS));
  } catch {
    return {};
  }
}
function keep(key: string, explained: Explained): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...readKept(), [key]: explained }));
  } catch {
    // Storage can be blocked or full. The answer then lasts until the page is closed.
  }
}
/** Whether enough of today's answers are left to write one without being asked. */
export function enoughLeft(kept: Record<string, Explained>, now = Date.now()): boolean {
  const today = new Date(now).toISOString().slice(0, 10);
  const newest = Object.values(kept).map(({ answer }) => answer).filter(({ writtenAt }) => writtenAt.startsWith(today)).sort((a, b) => b.writtenAt.localeCompare(a.writtenAt))[0];
  return !newest || newest.remainingToday > RESERVE;
}

const AUTO = "darshan-explain-by-itself";
const listeners = new Set<() => void>();
let auto: boolean | undefined;
function readAuto(): boolean {
  try {
    auto ??= localStorage.getItem(AUTO) !== "no";
  } catch {
    auto = true;
  }
  return auto;
}
export function setAuto(on: boolean): void {
  auto = on;
  try {
    localStorage.setItem(AUTO, on ? "yes" : "no");
  } catch {
    // As above.
  }
  listeners.forEach((notify) => { notify(); });
}
export const useAuto = () => useSyncExternalStore((notify) => { listeners.add(notify); return () => { listeners.delete(notify); }; }, readAuto);

/** AI is the owner's. Guests get the plain data. */
export function useAi(): { services: string[]; youtube: boolean } {
  const owner = useOwner();
  const { data } = useQuery({ ...aiQuery, enabled: owner });
  return owner && data ? data : { services: [], youtube: false };
}

export interface Ask {
  key: string;
  kind: "overview" | "topics";
  about: string;
  /** Undefined while the data is loading. */
  entries: Entry[] | undefined;
}
const explainedQuery = ({ key, kind, about, entries = [] }: Ask) => {
  const kept = readKept()[key];
  return queryOptions({
    queryKey: ["explained", key],
    queryFn: async ({ signal }): Promise<Explained> => {
      const body: BriefingRequest = { kind, about, items: entries.map(({ text }, index) => ({ id: index + 1, text })) };
      const answer: Briefing = await apiAsk("/api/briefing", body, briefingSchema, signal);
      const explained = { answer, items: entries.map(({ id, title, link, sourceUrl, retrievedAt }) => ({ id, title, ...(link ? { link } : {}), sourceUrl, retrievedAt })) };
      keep(key, explained);
      return explained;
    },
    ...(kept ? { initialData: kept, initialDataUpdatedAt: Date.parse(kept.answer.writtenAt) } : {}),
    staleTime: KEEP_MS,
    gcTime: Infinity,
    // Every try counts against the day's allowance.
    retry: false, retryOnMount: false, refetchOnReconnect: false,
  });
};

/** `start` lets it ask. Without it, only an answer that is already there is shown. */
export function useExplained(ask: Ask, start: boolean) {
  const { services } = useAi();
  const ready = services.length > 0 && (ask.entries?.length ?? 0) > 0;
  const query = useQuery({ ...explainedQuery(ask), enabled: ready && start });
  return { ...query, ready, services };
}

const clean = (text: string) => text.replace(/\s+/g, " ").trim();
const given = (row: Pick<Row, "id" | "title" | "sourceUrl" | "retrievedAt"> & { link?: string | undefined }): Given => ({ id: row.id, title: row.title, ...(row.link ? { link: row.link } : {}), sourceUrl: row.sourceUrl, retrievedAt: row.retrievedAt });

/** A table's first rows, with each figure named by its column. */
export function rowEntries(panel: Pick<Panel, "title" | "columns">, rows: readonly Row[], most: number, longest = 300): Entry[] {
  return rows.slice(0, most).map((row) => {
    const cells = row.cells.map((cell, index) => `${panel.columns[index]?.name ?? ""}: ${typeof cell === "string" ? cell : cell.text}`);
    return { ...given(row), text: clean(`${panel.title}. ${cells.join(", ")}${row.why ? `. ${row.why}` : ""}`).slice(0, longest) };
  });
}
/** Only topics that something was published about. The AI may not use what it remembers. */
export function topicEntries(rows: readonly Row[], most = 15): Entry[] {
  return rows.filter(({ why }) => why).slice(0, most).map((row) => {
    const said = row.facts.filter(([label]) => label === "In the news" || label === "What it is about").map(([, value]) => value);
    return { ...given(row), text: clean(`${row.title}: ${said.join(" | ")}`).slice(0, 700) };
  });
}
export const itemEntry = (label: string, item: MapItem): Entry => ({
  ...given({ ...item, id: `${label} ${item.id}` }),
  text: clean(`${label}, ${item.sourceName}${item.time === undefined ? "" : `, ${new Date(item.time).toISOString().slice(0, 10)}`}: ${item.title}`).slice(0, 300),
});

/** What the AI wrote for each row. */
export function linesOf(explained: Explained | undefined): ReadonlyMap<string, string> {
  return new Map((explained?.answer.points ?? []).flatMap(({ text, sources }) => sources.slice(0, 1).flatMap((id) => {
    const item = explained?.items[id - 1];
    return item ? [[item.id, text] as const] : [];
  })));
}

// Each panel leaves its newest rows here, for the page's overview.
const shown = new Map<string, { panel: Panel; rows: Row[] | null }>();
const watchers = new Set<() => void>();
let version = 0;
/** Null when the panel has failed. */
export function report(panel: Panel, rows: Row[] | null): void {
  shown.set(panel.code, { panel, rows });
  version++;
  watchers.forEach((notify) => { notify(); });
}
export function useShown(): ReadonlyMap<string, { panel: Panel; rows: Row[] | null }> {
  useSyncExternalStore((notify) => { watchers.add(notify); return () => { watchers.delete(notify); }; }, () => version);
  return shown;
}

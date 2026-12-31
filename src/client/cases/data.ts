import { queryOptions } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";
import { z } from "zod";
import { caseListSchema, caseSchema, LONGEST_RAW, mayKeep, SAVE_AT_ONCE, savedSchema, type CaseChange, type Rating, type Save, type SourceRun } from "../../shared/cases";
import type { Indicator } from "../../shared/indicator";
import type { Finding, SourceInfo } from "../../shared/lookup";
import { apiAsk, apiGet, apiPost } from "../lib/api";
import { lookupQuery, queryClient } from "../lib/queries";
import { exploitedQuery } from "../monitor/panels";

export const casesQuery = queryOptions({ queryKey: ["cases"], queryFn: ({ signal }) => apiGet("/api/cases", caseListSchema, signal), staleTime: 30_000 });
export const caseQuery = (id: string) => queryOptions({ queryKey: ["case", id], queryFn: ({ signal }) => apiGet(`/api/cases/${encodeURIComponent(id)}`, caseSchema, signal), staleTime: 10_000 });

const refresh = async (id?: string) => {
  await Promise.all([queryClient.invalidateQueries({ queryKey: casesQuery.queryKey }), ...(id ? [queryClient.invalidateQueries({ queryKey: ["case", id] })] : [])]);
};
const change = async (id: string, path: string, body?: unknown) => {
  await apiPost(`/api/cases/${encodeURIComponent(id)}${path}`, body);
  await refresh(id);
};

export async function addCase(title: string): Promise<string> {
  const { id } = await apiAsk("/api/cases", { title }, z.object({ id: z.string() }));
  await refresh();
  return id;
}
export const editCase = (id: string, body: CaseChange) => change(id, "", body);
export const setTags = (id: string, tags: string[]) => change(id, "/tags", { tags });
export const rate = (id: string, finding: string, rating: Rating) => change(id, `/findings/${finding}/rating`, rating);
export const removeFinding = (id: string, finding: string) => change(id, `/findings/${finding}/remove`);
export const addNote = (id: string, body: string, findingId?: string) => change(id, "/notes", { body, findingId });
export const deleteNote = (id: string, note: string) => change(id, `/notes/${note}/delete`);
export async function deleteCase(id: string): Promise<void> {
  await apiPost(`/api/cases/${encodeURIComponent(id)}/delete`);
  if (currentCase.read() === id) currentCase.write("");
  queryClient.removeQueries({ queryKey: ["case", id] });
  await refresh();
}

export type Found = Save["findings"][number];
const KEV = { sourceId: "cisa-kev", sourceName: "CISA KEV" };

/** Everything the sources answered for one search, read from what the page already loaded. Asks nothing. */
export function gather(sources: readonly SourceInfo[], indicator: Indicator): { findings: Found[]; runs: SourceRun[]; unfinished: number } {
  const findings: Found[] = [];
  const runs: SourceRun[] = [];
  let unfinished = 0;
  for (const source of sources) {
    const state = queryClient.getQueryState(lookupQuery(source.id, indicator).queryKey);
    if (state?.fetchStatus === "fetching") unfinished++;
    if (!state || (!state.data && !state.error)) continue;
    const run = { sourceId: source.id, sourceName: source.name, sourceUrl: null, message: null };
    if (state.error) {
      runs.push({ ...run, status: "unavailable", message: state.error.message, attemptedAt: new Date(state.errorUpdatedAt).toISOString() });
      continue;
    }
    const { data } = state;
    if (!data) continue;
    const asked = new Date(state.dataUpdatedAt).toISOString();
    if (!("findings" in data)) {
      runs.push({ ...run, sourceUrl: data.sourceUrl ?? null, status: data.status, message: data.message, attemptedAt: asked });
      continue;
    }
    const messages = [...data.warnings];
    if (data.stale) messages.push(`${data.stale.message} An older answer, from ${data.retrievedAt}, was used.`);
    if (data.findings.some(({ sourceUrl }) => !mayKeep(sourceUrl))) messages.push("Its findings are not saved, because its terms do not allow keeping them.");
    runs.push({ ...run, sourceUrl: data.sourceUrl, status: data.stale?.status ?? data.status, message: messages.join(" ").slice(0, 1_000) || null, attemptedAt: data.stale ? asked : data.retrievedAt });
    findings.push(...data.findings.map((finding) => ({ ...finding, sourceId: source.id })));
  }
  if (indicator.type === "cve") {
    const list = queryClient.getQueryData(exploitedQuery.queryKey);
    const first = list?.rows[0];
    if (list && first) {
      const row = list.rows.find(({ id }) => id === indicator.value);
      runs.push({ ...KEV, sourceUrl: first.sourceUrl, status: row ? "ok" : "empty", message: null, attemptedAt: first.retrievedAt });
      if (row) findings.push({ ...KEV, title: "Used by attackers", value: row.title, sourceUrl: row.sourceUrl, retrievedAt: row.retrievedAt, raw: row.raw });
    }
  }
  return { findings, runs, unfinished };
}

export const canSave = (finding: Finding) => mayKeep(finding.sourceUrl) && finding.value.length <= 5_000 && JSON.stringify(finding.raw ?? null).length <= LONGEST_RAW;

/** Saves findings with the status of every source, so a report can say which ones did not answer. */
export async function saveFindings(id: string, indicator: Indicator, found: readonly Found[], runs: readonly SourceRun[]): Promise<{ saved: number; already: number; leftOut: number }> {
  const keep = found.filter(canSave);
  const total = { saved: 0, already: 0, leftOut: found.length - keep.length };
  try {
    for (let from = 0; from === 0 || from < keep.length; from += SAVE_AT_ONCE) {
      const answer = await apiAsk(`/api/cases/${encodeURIComponent(id)}/findings`, { indicator, findings: keep.slice(from, from + SAVE_AT_ONCE), runs: from === 0 ? runs : [] }, savedSchema);
      total.saved += answer.saved;
      total.already += answer.already;
    }
  } finally {
    // Also after a failure: the parts before it were saved.
    await refresh(id);
  }
  return total;
}

/** The case that findings are being saved to. Only its id is kept, in this browser. */
const KEY = "darshan-case";
const listeners = new Set<() => void>();
let chosen: string | undefined;
export const currentCase = {
  read: (): string => {
    if (chosen === undefined) {
      try {
        chosen = localStorage.getItem(KEY) ?? "";
      } catch {
        chosen = "";
      }
    }
    return chosen;
  },
  write: (id: string): void => {
    chosen = id;
    try {
      localStorage.setItem(KEY, id);
    } catch {
      // Storage can be blocked. The choice then lasts until the page is closed.
    }
    listeners.forEach((notify) => { notify(); });
  },
  use: function useCurrentCase(): string {
    return useSyncExternalStore((notify) => { listeners.add(notify); return () => { listeners.delete(notify); }; }, currentCase.read);
  },
};

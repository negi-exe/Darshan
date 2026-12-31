import { useMutation, useQuery } from "@tanstack/react-query";
import { createContext, use, useState, type ReactNode, type SubmitEvent } from "react";
import { Link } from "react-router";
import type { Indicator } from "../../shared/indicator";
import type { SourceInfo } from "../../shared/lookup";
import { useOwner } from "../guests/guests";
import { ApiError } from "../lib/api";
import { addCase, canSave, casesQuery, currentCase, gather, saveFindings, type Found } from "./data";

interface Saver {
  save: (finding: Found) => Promise<void>;
  isSaved: (finding: Found) => boolean;
}
/** Null when no case is chosen, and for guests. */
const SaverContext = createContext<Saver | null>(null);

const keyOf = ({ sourceId, title, value, retrievedAt }: Found) => JSON.stringify([sourceId, title, value, retrievedAt]);
export const message = (error: unknown) => (error instanceof ApiError ? error.message : "Something went wrong. Try again.");
export const button = "min-h-9 border border-line bg-panel px-3 font-medium text-accent hover:bg-accent-soft disabled:cursor-default disabled:text-muted";
export const field = "min-h-9 min-w-0 max-w-full border border-muted bg-page px-2";

/** The bar above the results that chooses a case, and the Save buttons below it. */
export function SaveToCase({ sources, indicator, children }: { sources: readonly SourceInfo[]; indicator: Indicator; children: ReactNode }) {
  return useOwner() ? <Bar sources={sources} indicator={indicator}>{children}</Bar> : children;
}

function Bar({ sources, indicator, children }: { sources: readonly SourceInfo[]; indicator: Indicator; children: ReactNode }) {
  const { data, error } = useQuery(casesQuery);
  const chosen = currentCase.use();
  const [naming, setNaming] = useState(false);
  const [title, setTitle] = useState("");
  const [saved, setSaved] = useState<ReadonlySet<string>>(new Set());
  const open = data?.cases.filter(({ status }) => status === "open") ?? [];
  const target = open.find(({ id }) => id === chosen);

  const make = useMutation({ mutationFn: () => addCase(title), onSuccess: (id) => { choose(id); setTitle(""); setNaming(false); } });
  const save = useMutation({
    mutationFn: async ({ id, only }: { id: string; only?: Found }) => {
      const all = gather(sources, indicator);
      const findings = only ? [only] : all.findings;
      const result = await saveFindings(id, indicator, findings, all.runs);
      setSaved((before) => new Set([...before, ...findings.filter(canSave).map(keyOf)]));
      return { ...result, sources: all.runs.length, unfinished: only ? 0 : all.unfinished };
    },
  });
  function choose(id: string) {
    currentCase.write(id);
    setSaved(new Set());
    save.reset();
  }
  const submit = (event: SubmitEvent<HTMLFormElement>) => { event.preventDefault(); make.mutate(); };
  const saver: Saver | null = target
    ? { save: async (finding) => { await save.mutateAsync({ id: target.id, only: finding }).catch(() => undefined); }, isSaved: (finding) => saved.has(keyOf(finding)) }
    : null;

  return (
    <SaverContext value={saver}>
      <section aria-label="Save to a case" className="mt-5 border border-line bg-panel px-4 py-3">
        <div className="flex flex-wrap items-end gap-3">
          <label className="block min-w-0"><span className="block text-sm text-muted">Save to case</span>
            <select value={target?.id ?? ""} onChange={(event) => { choose(event.target.value); }} className={field}>
              <option value="">None chosen</option>
              {open.map(({ id, title: name }) => <option key={id} value={id}>{name.length > 60 ? `${name.slice(0, 60)}…` : name}</option>)}
            </select>
          </label>
          {target ? <button type="button" disabled={save.isPending} onClick={() => { save.mutate({ id: target.id }); }} className={button}>{save.isPending ? "Saving…" : "Save everything found"}</button> : null}
          {target ? <Link to={`/cases/${target.id}`} className="py-1.5 text-accent underline">Open case</Link> : null}
          <button type="button" aria-expanded={naming} onClick={() => { setNaming(!naming); }} className={button}>New case</button>
        </div>
        {naming ? (
          <form aria-label="New case" onSubmit={submit} className="mt-3 flex flex-wrap items-end gap-3">
            <label className="block min-w-0"><span className="block text-sm text-muted">Title</span><input autoFocus value={title} onChange={(event) => { setTitle(event.target.value); }} required maxLength={200} autoComplete="off" className={field} /></label>
            <button type="submit" disabled={make.isPending} className={button}>{make.isPending ? "Making…" : "Make case"}</button>
          </form>
        ) : null}
        {make.error ? <p role="alert" className="mt-2 text-bad">{message(make.error)}</p> : null}
        {error ? <p role="alert" className="mt-2 text-bad">Your cases could not be loaded. {message(error)}</p> : null}
        {save.error ? <p role="alert" className="mt-2 text-bad">Not everything was saved. {message(save.error)}</p> : null}
        <p role="status" className="mt-2 text-sm text-muted">
          {save.data ? describeSave(save.data) : target ? "Each save also records which sources answered and which did not." : "Choose a case to save findings from this page."}
        </p>
      </section>
      {children}
    </SaverContext>
  );
}

function describeSave({ saved, already, leftOut, sources, unfinished }: { saved: number; already: number; leftOut: number; sources: number; unfinished: number }): string {
  return [
    `Saved ${saved} ${saved === 1 ? "finding" : "findings"} and the status of ${sources} ${sources === 1 ? "source" : "sources"}.`,
    already > 0 ? `${already} ${already === 1 ? "was" : "were"} already in the case.` : "",
    leftOut > 0 ? `${leftOut} left out, because the source’s terms do not allow keeping ${leftOut === 1 ? "it" : "them"} or ${leftOut === 1 ? "it is" : "they are"} too large.` : "",
    unfinished > 0 ? `${unfinished} ${unfinished === 1 ? "source" : "sources"} had not finished. Save again when ${unfinished === 1 ? "it has" : "they have"}.` : "",
  ].filter(Boolean).join(" ");
}

export function SaveButton({ finding }: { finding: Found }) {
  const saver = use(SaverContext);
  const [saving, setSaving] = useState(false);
  if (!saver || !canSave(finding)) return null;
  const done = saver.isSaved(finding);
  const label = `${finding.title} ${finding.value.slice(0, 80)}`;
  return (
    <button type="button" disabled={done || saving} aria-label={done ? `Saved ${label}` : `Save ${label}`} onClick={() => { setSaving(true); void saver.save(finding).finally(() => { setSaving(false); }); }} className="min-h-6 shrink-0 text-sm text-accent hover:underline disabled:text-muted disabled:no-underline">
      {done ? "Saved" : "Save"}
    </button>
  );
}

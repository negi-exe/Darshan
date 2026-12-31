import { useMutation, useQuery } from "@tanstack/react-query";
import { useState, type ReactNode, type SubmitEvent } from "react";
import { useNavigate, useParams } from "react-router";
import { CREDIBILITY, RELIABILITY, type Case, type Credibility, type Reliability, type SavedFinding } from "../../shared/cases";
import type { Indicator } from "../../shared/indicator";
import { DetailDrawer } from "../components/detail-drawer";
import { ErrorNotice } from "../components/error-notice";
import { CopyButton, PivotLink, Value } from "../components/pivot-link";
import { StatusLabel } from "../components/status";
import { Time } from "../components/time";
import { describeType } from "../lib/indicator-names";
import { sourcesQuery } from "../lib/queries";
import { addNote, caseQuery, deleteCase, deleteNote, editCase, rate, removeFinding, setTags } from "./data";
import { toCsv, toHtml, toJson, toMarkdown } from "./report";
import { button, field, message } from "./saver";

export function CasePage() {
  const { id = "" } = useParams();
  const { data, error, refetch } = useQuery(caseQuery(id));
  return (
    <div className="max-w-5xl">
      {/* Not the case's title: titles end up in browser history and screen shares. */}
      <title>Case | Darshan</title>
      {error ? <ErrorNotice title={data ? "The case could not be refreshed" : "This case could not be loaded"} error={error} onRetry={() => void refetch()} /> : null}
      {!data && !error ? <p role="status" className="text-muted">Loading the case…</p> : null}
      {data ? <Contents key={data.id} data={data} /> : null}
    </div>
  );
}

function Contents({ data }: { data: Case }) {
  const groups = new Map<string, SavedFinding[]>();
  for (const finding of data.findings) {
    const key = `${finding.indicatorType} ${finding.indicatorValue}`;
    groups.set(key, [...(groups.get(key) ?? []), finding]);
  }
  return (
    <>
      <About data={data} />
      <Export data={data} />
      <section aria-labelledby="findings" className="mt-8">
        <h2 id="findings" className="text-lg font-semibold">Findings <span className="text-sm font-normal text-muted">({data.findings.length})</span></h2>
        <p className="mt-1 max-w-prose text-sm text-muted">Ratings use the Admiralty scale: how reliable the source is, and how credible this piece of information is. They stay blank until you set them.</p>
        {groups.size === 0 ? <p className="mt-3">Nothing saved yet. Look something up, choose this case above the results and select “Save”.</p> : null}
        {[...groups].map(([key, findings]) => <Group key={key} data={data} findings={findings} />)}
      </section>
      <Notes data={data} />
      <Statuses data={data} />
      <Timeline data={data} />
      <Delete data={data} />
    </>
  );
}

function About({ data }: { data: Case }) {
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(data.title);
  const [description, setDescription] = useState(data.description);
  const [tags, setTagText] = useState(data.tags.join(", "));
  const status = useMutation({ mutationFn: () => editCase(data.id, { status: data.status === "open" ? "closed" : "open" }) });
  const save = useMutation({
    mutationFn: async () => {
      if (title !== data.title || description !== data.description) await editCase(data.id, { title, description });
      const wanted = tags.split(",").map((tag) => tag.trim()).filter(Boolean);
      if (wanted.join() !== data.tags.join()) await setTags(data.id, wanted);
    },
    onSuccess: () => { setEditing(false); },
  });
  const begin = () => { setTitle(data.title); setDescription(data.description); setTagText(data.tags.join(", ")); setEditing(true); };
  const submit = (event: SubmitEvent<HTMLFormElement>) => { event.preventDefault(); save.mutate(); };
  return (
    <>
      <p className="text-sm text-muted">Case, {data.status === "open" ? "open" : "closed"}</p>
      <h1 className="text-2xl font-semibold wrap-anywhere">{data.title}</h1>
      {editing ? (
        <form aria-label="Edit case" onSubmit={submit} className="mt-4 max-w-2xl space-y-3">
          <label className="block"><span className="block text-sm text-muted">Title</span><input value={title} onChange={(event) => { setTitle(event.target.value); }} required maxLength={200} autoComplete="off" className={`${field} w-full`} /></label>
          <label className="block"><span className="block text-sm text-muted">Description</span><textarea value={description} onChange={(event) => { setDescription(event.target.value); }} maxLength={5_000} rows={4} className={`${field} w-full py-1`} /></label>
          <label className="block"><span className="block text-sm text-muted">Tags, separated by commas</span><input value={tags} onChange={(event) => { setTagText(event.target.value); }} autoComplete="off" className={`${field} w-full`} /></label>
          <div className="flex gap-3"><button type="submit" disabled={save.isPending} className={button}>{save.isPending ? "Saving…" : "Save changes"}</button><button type="button" onClick={() => { setEditing(false); }} className={button}>Cancel</button></div>
          {save.error ? <p role="alert" className="text-bad">{message(save.error)}</p> : null}
        </form>
      ) : (
        <>
          {data.description ? <p className="mt-2 max-w-prose whitespace-pre-wrap wrap-anywhere">{data.description}</p> : null}
          <p className="mt-2 text-sm text-muted">{data.tags.length > 0 ? `Tags: ${data.tags.join(", ")}. ` : ""}Opened <Time iso={data.createdAt} />. Changed <Time iso={data.updatedAt} />.</p>
          <div className="mt-3 flex flex-wrap gap-3">
            <button type="button" onClick={begin} className={button}>Edit</button>
            <button type="button" disabled={status.isPending} onClick={() => { status.mutate(); }} className={button}>{data.status === "open" ? "Close case" : "Reopen case"}</button>
          </div>
          {status.error ? <p role="alert" className="mt-2 text-bad">{message(status.error)}</p> : null}
        </>
      )}
    </>
  );
}

const FORMATS = [
  { name: "Markdown", make: toMarkdown, ending: "md", type: "text/markdown" },
  { name: "Web page to print", make: toHtml, ending: "html", type: "text/html" },
  { name: "CSV", make: toCsv, ending: "csv", type: "text/csv" },
  { name: "JSON", make: toJson, ending: "json", type: "application/json" },
] as const;

function Export({ data }: { data: Case }) {
  const sources = useQuery(sourcesQuery);
  const download = ({ make, ending, type }: (typeof FORMATS)[number]) => {
    const now = new Date();
    const url = URL.createObjectURL(new Blob([make(data, sources.data?.sources ?? [], now)], { type: `${type};charset=utf-8` }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `darshan-case-${now.toISOString().slice(0, 10)}.${ending}`;
    link.click();
    setTimeout(() => { URL.revokeObjectURL(url); }, 10_000);
  };
  return (
    <section aria-labelledby="export" className="mt-8">
      <h2 id="export" className="text-lg font-semibold">Export a report</h2>
      <p className="mt-1 max-w-prose text-sm text-muted">Each has the findings, your ratings and notes, the sources with their times, which ones failed, and the limitations. Addresses are made unclickable, except in JSON, which keeps the originals too. For a PDF, open the web page and print it.</p>
      <div className="mt-2 flex flex-wrap gap-3">
        {FORMATS.map((format) => <button key={format.ending} type="button" onClick={() => { download(format); }} className={button}>{format.name}</button>)}
      </div>
    </section>
  );
}

const FIRST = 25;

function Group({ data, findings }: { data: Case; findings: SavedFinding[] }) {
  const [all, setAll] = useState(false);
  const first = findings[0];
  if (!first) return null;
  const indicator: Indicator = { type: first.indicatorType, value: first.indicatorValue };
  return (
    <section aria-label={`Findings about ${indicator.value}`} className="mt-4 border border-line bg-panel">
      <h3 className="border-b border-line px-4 py-2.5"><span className="text-sm text-muted">{describeType(indicator)} </span><span className="font-mono"><PivotLink indicator={indicator} /></span></h3>
      <ul>{(all ? findings : findings.slice(0, FIRST)).map((finding) => <Row key={finding.id} data={data} finding={finding} indicator={indicator} />)}</ul>
      {!all && findings.length > FIRST ? <div className="border-t border-line px-4 py-2.5"><button type="button" onClick={() => { setAll(true); }} className={button}>Show all {findings.length}</button></div> : null}
    </section>
  );
}

function Row({ data, finding, indicator }: { data: Case; finding: SavedFinding; indicator: Indicator }) {
  const [open, setOpen] = useState(false);
  const [noting, setNoting] = useState(false);
  const sources = useQuery(sourcesQuery);
  const rating = useMutation({ mutationFn: (next: Partial<Pick<SavedFinding, "reliability" | "credibility">>) => rate(data.id, finding.id, { reliability: finding.reliability, credibility: finding.credibility, ...next }) });
  const remove = useMutation({ mutationFn: () => removeFinding(data.id, finding.id) });
  const notes = data.notes.filter(({ findingId }) => findingId === finding.id);
  const value = <Value value={finding.value} sourceId={finding.sourceId} current={indicator} />;
  const name = `${finding.title} ${finding.value.slice(0, 80)}`;
  const small = "min-h-8 border border-muted bg-page px-1 text-sm";
  const text = "min-h-6 text-sm text-accent hover:underline disabled:text-muted";
  return (
    <li className="space-y-1.5 border-line px-4 py-2.5 not-first:border-t">
      <div className="grid gap-x-6 sm:grid-cols-[11rem_minmax(0,1fr)]">
        <span className="text-sm text-muted">{finding.title}</span>
        <span className="font-mono text-[0.875em] wrap-anywhere">{value}</span>
      </div>
      <p className="text-sm text-muted">{finding.sourceName}, retrieved <Time iso={finding.retrievedAt} /></p>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <label className="text-sm text-muted">Source <select aria-label={`Source reliability of ${name}`} value={finding.reliability ?? ""} disabled={rating.isPending} onChange={(event) => { rating.mutate({ reliability: (event.target.value || null) as Reliability | null }); }} className={small}>
          <option value="">Not rated</option>
          {Object.entries(RELIABILITY).map(([key, label]) => <option key={key} value={key}>{key}: {label}</option>)}
        </select></label>
        <label className="text-sm text-muted">Information <select aria-label={`Credibility of ${name}`} value={finding.credibility ?? ""} disabled={rating.isPending} onChange={(event) => { rating.mutate({ credibility: event.target.value ? (Number(event.target.value) as Credibility) : null }); }} className={small}>
          <option value="">Not rated</option>
          {Object.entries(CREDIBILITY).map(([key, label]) => <option key={key} value={key}>{key}: {label}</option>)}
        </select></label>
        <CopyButton text={finding.value} label={name} />
        <button type="button" aria-haspopup="dialog" onClick={() => { setOpen(true); }} className={text}>Details<span className="sr-only"> of {name}</span></button>
        <button type="button" aria-expanded={noting} onClick={() => { setNoting(!noting); }} className={text}>Add note<span className="sr-only"> to {name}</span></button>
        <Confirm label="Remove" about={name} pending={remove.isPending} onConfirm={() => { remove.mutate(); }} className={text} />
      </div>
      {rating.error ?? remove.error ? <p role="alert" className="text-bad">{message(rating.error ?? remove.error)}</p> : null}
      {notes.map((note) => <Note key={note.id} data={data} note={note} />)}
      {noting ? <NoteForm data={data} findingId={finding.id} onDone={() => { setNoting(false); }} /> : null}
      {open ? <DetailDrawer finding={{ ...finding, raw: readJson(finding.rawJson) }} value={value} linksOpen={sources.data?.sources.find(({ id }) => id === finding.sourceId)?.linksOpen ?? false} onClose={() => { setOpen(false); }} /> : null}
    </li>
  );
}

/** Deleting takes two presses. */
function Confirm({ label, about, pending, onConfirm, className }: { label: string; about: string; pending: boolean; onConfirm: () => void; className: string }) {
  const [asked, setAsked] = useState(false);
  if (!asked) return <button type="button" onClick={() => { setAsked(true); }} className={className}>{label}<span className="sr-only"> {about}</span></button>;
  return (
    <span className="inline-flex flex-wrap items-center gap-3">
      <button type="button" autoFocus disabled={pending} onClick={onConfirm} className={className}>{pending ? "Working…" : `Yes, ${label.toLowerCase()}`}<span className="sr-only"> {about}</span></button>
      <button type="button" onClick={() => { setAsked(false); }} className={className}>Keep<span className="sr-only"> {about}</span></button>
    </span>
  );
}

function NoteForm({ data, findingId, onDone }: { data: Case; findingId?: string; onDone?: () => void }) {
  const [body, setBody] = useState("");
  const add = useMutation({ mutationFn: () => addNote(data.id, body, findingId), onSuccess: () => { setBody(""); onDone?.(); } });
  const submit = (event: SubmitEvent<HTMLFormElement>) => { event.preventDefault(); add.mutate(); };
  return (
    <form aria-label={findingId ? "New note on this finding" : "New note"} onSubmit={submit} className="mt-2 max-w-2xl">
      <label className="block"><span className="block text-sm text-muted">Note</span><textarea value={body} onChange={(event) => { setBody(event.target.value); }} required maxLength={10_000} rows={3} className={`${field} w-full py-1`} /></label>
      <button type="submit" disabled={add.isPending} className={`${button} mt-2`}>{add.isPending ? "Saving…" : "Save note"}</button>
      {add.error ? <p role="alert" className="mt-2 text-bad">{message(add.error)}</p> : null}
    </form>
  );
}

function Note({ data, note }: { data: Case; note: Case["notes"][number] }) {
  const remove = useMutation({ mutationFn: () => deleteNote(data.id, note.id) });
  return (
    <div className="max-w-2xl border-l-4 border-line pl-3">
      <p className="whitespace-pre-wrap wrap-anywhere">{note.body}</p>
      <p className="flex flex-wrap items-center gap-x-4 text-sm text-muted"><Time iso={note.createdAt} /> <Confirm label="Delete" about="this note" pending={remove.isPending} onConfirm={() => { remove.mutate(); }} className="min-h-6 text-accent hover:underline" /></p>
      {remove.error ? <p role="alert" className="text-bad">{message(remove.error)}</p> : null}
    </div>
  );
}

function Notes({ data }: { data: Case }) {
  const notes = data.notes.filter(({ findingId }) => !findingId);
  return (
    <section aria-labelledby="notes" className="mt-8">
      <h2 id="notes" className="text-lg font-semibold">Notes on the case</h2>
      <div className="mt-2 space-y-3">{notes.map((note) => <Note key={note.id} data={data} note={note} />)}</div>
      <NoteForm data={data} />
    </section>
  );
}

const RUNS = { ok: ["good", "Answered"], empty: ["neutral", "Nothing found"], rate_limited: ["warn", "Rate limited"], unavailable: ["bad", "Unavailable"], not_configured: ["neutral", "Not set up"] } as const;

function Statuses({ data }: { data: Case }) {
  return (
    <section aria-labelledby="statuses" className="mt-8">
      <h2 id="statuses" className="text-lg font-semibold">What the sources answered</h2>
      {data.runs.length === 0 ? <p className="mt-2 text-muted">Recorded when you save findings.</p> : (
        <Folded count={data.runs.length} what="answers">
          {data.runs.map((run, index) => {
            const [tone, words] = RUNS[run.status];
            return (
              <li key={index} className="border-t border-line px-4 py-2">
                <span className="font-medium">{run.sourceName}</span> on <span className="font-mono text-[0.875em] wrap-anywhere">{run.indicatorValue}</span>: <StatusLabel tone={tone}>{words}</StatusLabel>
                <span className="block text-sm text-muted">{run.message ? `${run.message} ` : ""}<Time iso={run.attemptedAt} /></span>
              </li>
            );
          })}
        </Folded>
      )}
    </section>
  );
}

const EVENTS: Record<string, string> = { created: "Case opened", edited: "Title or description changed", closed: "Case closed", reopened: "Case reopened", noted: "Note added", "note deleted": "Note deleted" };

function describeEvent({ kind, detailJson }: Case["events"][number]): string {
  const detail = readJson(detailJson) as Record<string, unknown> | null;
  const get = (key: string) => (typeof detail?.[key] === "string" || typeof detail?.[key] === "number" ? String(detail[key]) : "");
  if (kind === "saved") return `Saved ${get("count")} ${get("count") === "1" ? "finding" : "findings"} about ${get("indicator")}`;
  if (kind === "removed") return `Removed a finding from ${get("source")}: ${get("title")} ${get("value")}`;
  if (kind === "tagged") return `Tags changed to ${Array.isArray(detail?.["tags"]) && detail["tags"].length > 0 ? detail["tags"].join(", ") : "none"}`;
  return EVENTS[kind] ?? kind;
}

function Timeline({ data }: { data: Case }) {
  return (
    <section aria-labelledby="timeline" className="mt-8">
      <h2 id="timeline" className="text-lg font-semibold">Timeline</h2>
      <Folded count={data.events.length} what="events">
        {data.events.map((event) => <li key={event.id} className="border-t border-line px-4 py-2"><span className="wrap-anywhere">{describeEvent(event)}</span><span className="block text-sm text-muted"><Time iso={event.createdAt} /></span></li>)}
      </Folded>
    </section>
  );
}

function Folded({ count, what, children }: { count: number; what: string; children: ReactNode[] }) {
  const [all, setAll] = useState(false);
  return (
    <>
      <ul className="mt-2 border-b border-line bg-panel">{all ? children : children.slice(0, 10)}</ul>
      {!all && count > 10 ? <button type="button" onClick={() => { setAll(true); }} className={`${button} mt-2`}>Show all {count} {what}</button> : null}
    </>
  );
}

function Delete({ data }: { data: Case }) {
  const navigate = useNavigate();
  const remove = useMutation({ mutationFn: () => deleteCase(data.id), onSuccess: () => { void navigate("/cases"); } });
  return (
    <section aria-labelledby="delete" className="mt-10 border-t border-line pt-5">
      <h2 id="delete" className="text-lg font-semibold">Delete this case</h2>
      <p className="mt-1 mb-3 max-w-prose text-muted">This deletes its findings, notes and timeline. It cannot be undone.</p>
      <Confirm label="Delete case" about="" pending={remove.isPending} onConfirm={() => { remove.mutate(); }} className={button} />
      {remove.error ? <p role="alert" className="mt-2 text-bad">{message(remove.error)}</p> : null}
    </section>
  );
}

function readJson(json: string): unknown {
  try {
    return JSON.parse(json);
  } catch {
    return json;
  }
}

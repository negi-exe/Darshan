import { useMutation, useQuery } from "@tanstack/react-query";
import { useState, type SubmitEvent } from "react";
import { Link, useNavigate } from "react-router";
import type { CaseSummary } from "../../shared/cases";
import { ErrorNotice } from "../components/error-notice";
import { Time } from "../components/time";
import { addCase, casesQuery, currentCase } from "./data";
import { button, field, message } from "./saver";

export function CasesPage() {
  const { data, error, refetch } = useQuery(casesQuery);
  const [title, setTitle] = useState("");
  const [filter, setFilter] = useState("");
  const navigate = useNavigate();
  const make = useMutation({ mutationFn: () => addCase(title), onSuccess: (id) => { currentCase.write(id); void navigate(`/cases/${id}`); } });
  const submit = (event: SubmitEvent<HTMLFormElement>) => { event.preventDefault(); make.mutate(); };
  const words = filter.trim().toLowerCase();
  const shown = data?.cases.filter((entry) => `${entry.title} ${entry.tags.join(" ")}`.toLowerCase().includes(words)) ?? [];
  return (
    <div className="max-w-4xl">
      <title>Cases | Darshan</title>
      <h1 className="text-2xl font-semibold">Cases</h1>
      <p className="mt-1 max-w-prose text-muted">A case keeps findings exactly as a source gave them, with your notes and ratings. Look something up, then save what matters.</p>
      <form aria-label="New case" onSubmit={submit} className="mt-4 flex flex-wrap items-end gap-3">
        <label className="block min-w-0"><span className="block text-sm text-muted">Title</span><input value={title} onChange={(event) => { setTitle(event.target.value); }} required maxLength={200} autoComplete="off" className={field} /></label>
        <button type="submit" disabled={make.isPending} className={button}>{make.isPending ? "Making…" : "Make case"}</button>
      </form>
      {make.error ? <p role="alert" className="mt-2 text-bad">{message(make.error)}</p> : null}
      {error ? <div className="mt-5"><ErrorNotice title="Your cases could not be loaded" error={error} onRetry={() => void refetch()} /></div> : null}
      {!data && !error ? <p role="status" className="mt-5 text-muted">Loading cases…</p> : null}
      {data?.cases.length === 0 ? <p className="mt-5 text-muted">No cases yet.</p> : null}
      {data && data.cases.length > 0 ? (
        <>
          <label className="mt-6 block"><span className="block text-sm text-muted">Filter by title or tag</span><input type="text" value={filter} onChange={(event) => { setFilter(event.target.value); }} maxLength={100} autoComplete="off" className={field} /></label>
          {shown.length === 0 ? <p className="mt-4 text-muted">No case has that title or tag.</p> : <ul className="mt-4 border-b border-line bg-panel">{shown.map((entry) => <Entry key={entry.id} entry={entry} />)}</ul>}
        </>
      ) : null}
    </div>
  );
}

function Entry({ entry: { id, title, status, findings, tags, updatedAt } }: { entry: CaseSummary }) {
  return (
    <li className="border-t border-line px-4 py-3">
      <Link to={`/cases/${id}`} className="font-medium text-accent underline wrap-anywhere">{title}</Link>
      <p className="text-sm text-muted">{status === "open" ? "Open" : "Closed"}, {findings} {findings === 1 ? "finding" : "findings"}{tags.length > 0 ? `, tagged ${tags.join(", ")}` : ""}. Changed <Time iso={updatedAt} />.</p>
    </li>
  );
}

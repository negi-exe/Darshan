import { useId, useState } from "react";
import { AiPoints } from "../components/ai-points";
import { Time } from "../components/time";
import { ApiError } from "../lib/api";
import type { Panel } from "../monitor/panels";
import { rowEntries, useAuto, useExplained, useShown, setAuto, enoughLeft, readKept, type Ask, type Explained } from "./explain";

const button = "min-h-6 text-accent underline disabled:cursor-default disabled:text-muted disabled:no-underline";

/** The AI's points, with what each number stands for. */
export function Explanation({ label, explained }: { label: string; explained: Explained }) {
  const [open, setOpen] = useState<number>();
  const item = open === undefined ? undefined : explained.items[open];
  return (
    <>
      <AiPoints label={label} answer={explained.answer} titles={explained.items.map(({ title }) => title)} onSource={(index) => { setOpen(index === open ? undefined : index); }} />
      <div role="status">
        {item ? (
          <div className="mt-2 border-l-2 border-accent bg-page px-3 py-2 text-sm">
            <p className="font-semibold wrap-anywhere">{(open ?? 0) + 1}. {item.title}</p>
            <p className="text-xs text-muted wrap-anywhere">{item.sourceUrl}, <Time iso={item.retrievedAt} /></p>
            {item.link ? <a href={item.link} target="_blank" rel="noopener noreferrer" className="inline-block min-h-6 text-accent underline">Read at the source</a> : null}
          </div>
        ) : null}
      </div>
    </>
  );
}

/** Writes itself once the data is there, unless that is turned off or few answers are left today. */
export function Overview({ ask, title = "In short", className = "", waiting }: { ask: Ask; title?: string; className?: string; waiting: boolean }) {
  const id = useId();
  const auto = useAuto();
  const [asked, setAsked] = useState(false);
  const left = enoughLeft(readKept());
  const { data, error, isFetching, ready, services, refetch } = useExplained(ask, asked || (auto && left && !waiting));
  if (services.length === 0) return null;
  const write = () => { if (data || error) void refetch(); else setAsked(true); };
  return (
    <section aria-labelledby={id} className={`frame min-w-0 bg-panel ${className}`}>
      <header className="title-bar px-2 py-1"><h2 id={id} className="text-sm font-semibold">{title}</h2></header>
      <div className="px-2.5 py-2 text-sm">
        {data ? <Explanation label={title} explained={data} /> : null}
        {error && !isFetching ? <p role="status" className="border-l-4 border-bad pl-3">{error instanceof ApiError ? error.message : "The summary could not be written."}</p> : null}
        {!data && !error ? <p role="status" className="text-muted">{isFetching ? "Writing a summary…" : waiting ? "Waiting for the data…" : !ready ? "There is nothing to summarize now." : !left && auto ? "Few AI answers are left today, so this is written only when you ask." : "No summary yet."}</p> : null}
        <p className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted">
          <button type="button" onClick={write} disabled={isFetching || waiting || !ready} className={button}>{data || error ? "Write it again" : "Write a summary"}</button>
          <label className="flex min-h-6 items-center gap-1.5"><input type="checkbox" checked={auto} onChange={(event) => { setAuto(event.target.checked); }} className="size-4" /> Write AI summaries by themselves</label>
          <span>What is on this page goes to {services.join(", or if that fails to ")}.</span>
        </p>
      </div>
    </section>
  );
}

/** What stands out on a page of panels. */
export function PageOverview({ name, panels, subject = "", className }: { name: string; panels: readonly Panel[]; subject?: string; className?: string }) {
  const shown = useShown();
  const used = panels.filter(({ noAi }) => !noAi);
  const waiting = used.some(({ code }) => !shown.has(code));
  const each = Math.max(2, Math.floor(40 / used.length));
  const entries = waiting ? undefined : used.flatMap((panel) => rowEntries(panel, shown.get(panel.code)?.rows ?? [], each).map((entry) => ({ ...entry, id: `${panel.code} ${entry.id}` })));
  return <Overview ask={{ key: `page ${name} ${subject}`, kind: "overview", about: `The first rows of each table on a page called ${name}${subject ? `, for ${subject}` : ""}. Each item starts with the name of its table. What the tables hold: ${used.map(({ title, about }) => `${title}: ${about}`).join(" ")}`.slice(0, 6_000), entries }} waiting={waiting} {...(className ? { className } : {})} />;
}

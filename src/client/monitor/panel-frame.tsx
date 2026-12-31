import { useId, useState } from "react";
import { Link } from "react-router";
import { PriceChange } from "../components/price-change";
import { StatusLabel } from "../components/status";
import { Time } from "../components/time";
import { ApiError } from "../lib/api";
import { Sparkline } from "./chart";
import type { Row } from "./data";
import type { Panel } from "./panels";

const clock = (time: number) => new Date(time).toISOString().slice(11, 19);

/** One panel. In the grid it scrolls inside a fixed height; on its own page it shows everything. */
export function PanelFrame({ panel, full = false }: { panel: Panel; full?: boolean }) {
  const { view, error, isFetching, updatedAt, retry } = panel.useData();
  const id = useId();
  const Heading = full ? "h1" : "h2";
  return (
    <section aria-labelledby={id} className={`flex min-w-0 flex-col bg-panel outline outline-line ${full ? "" : "h-80"}`}>
      <header className="flex items-center gap-2 border-b border-line px-2.5 py-1">
        <span aria-hidden="true" className="bg-accent px-1 font-mono text-xs font-medium text-panel">{panel.code}</span>
        <Heading id={id} className="min-w-0 flex-1 truncate text-sm font-semibold">
          {full ? panel.title : <Link to={`/panel/${panel.code}`} className="hover:underline">{panel.title}</Link>}
        </Heading>
        <span className="font-mono text-xs text-muted">{isFetching ? "Updating…" : updatedAt ? `${clock(updatedAt)} UTC` : ""}</span>
      </header>
      <div className="min-h-0 flex-1 overflow-auto" tabIndex={0} role="group" aria-label={`${panel.title}, data`}>
        {error ? (
          <p role="status" className="px-2.5 py-1.5 text-sm">
            <StatusLabel tone="bad">{view ? "Update failed" : "Unavailable"}</StatusLabel> {error instanceof ApiError || error.message ? error.message : "It could not be read."}{" "}
            <button type="button" onClick={retry} className="min-h-6 text-accent underline">Try again<span className="sr-only"> with {panel.title}</span></button>
          </p>
        ) : null}
        {view?.problems.map((problem) => <p key={problem} className="px-2.5 py-1 text-sm"><StatusLabel tone="warn">Incomplete</StatusLabel> {problem}</p>)}
        {!view && !error ? <p role="status" className="px-2.5 py-2 text-sm text-muted">Loading…</p> : null}
        {view?.chart ? <div className="px-2.5 pt-1.5">{view.chart}</div> : null}
        {view ? view.rows.length > 0 ? <PanelTable panel={panel} rows={view.rows} full={full} /> : <p className="px-2.5 py-2 text-sm text-muted">{view.empty}</p> : null}
        <p className="border-t border-line px-2.5 py-1.5 text-xs text-muted">
          {panel.about} <a href={panel.credit.url} target="_blank" rel="noopener noreferrer" className="underline">{panel.credit.text}</a>
        </p>
      </div>
    </section>
  );
}

export function PanelTable({ panel, rows, full }: { panel: Panel; rows: Row[]; full: boolean }) {
  const [open, setOpen] = useState<string>();
  return (
    <table className="w-full text-left text-[0.8125rem]/5">
      <caption className="sr-only">{panel.title}. Select the first cell of a row for its source.</caption>
      <thead className="sticky top-0 z-1 bg-panel text-xs text-muted">
        <tr>
          {panel.columns.filter(({ fullOnly }) => full || !fullOnly).map(({ name, numeric, wide }) => <th key={name} scope="col" className={`px-2.5 py-1 font-normal ${numeric ? "text-right" : ""} ${wide ? "w-full" : "whitespace-nowrap"}`}>{name}</th>)}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <RowLines key={row.id} row={row} columns={panel.columns} full={full} open={open === row.id} onToggle={() => { setOpen(open === row.id ? undefined : row.id); }} />
        ))}
      </tbody>
    </table>
  );
}

function RowLines({ row, columns, full, open, onToggle }: { row: Row; columns: Panel["columns"]; full: boolean; open: boolean; onToggle: () => void }) {
  return (
    <>
      <tr className="border-t border-line align-top hover:bg-accent-soft">
        {row.cells.map((cell, index) => {
          const { text, direction, spark, live } = typeof cell === "string" ? { text: cell } : cell;
          const column = columns[index];
          if (column?.fullOnly && !full) return null;
          const side = index > 0 && !column?.wide && !column?.numeric;
          const shown = direction ? <PriceChange direction={direction}>{text}</PriceChange> : text;
          return (
            <td key={column?.name ?? index} className={`px-2.5 py-0.5 ${column?.wide ? "min-w-32 wrap-anywhere" : side ? `whitespace-nowrap ${full ? "" : "max-w-37 truncate"}` : "font-mono whitespace-nowrap"} ${column?.numeric ? "text-right" : ""}`} title={side && !full ? text : undefined}>
              {index === 0 ? <button type="button" aria-expanded={open} onClick={onToggle} className="min-h-6 text-left whitespace-nowrap text-accent hover:underline">{shown}</button> : live ? <span key={text} className="changed">{shown}</span> : shown}
              {spark && spark.length > 1 ? <span className="ml-2"><Sparkline values={spark} /></span> : null}
            </td>
          );
        })}
      </tr>
      {open ? (
        <tr>
          <td colSpan={columns.length} className="border-l-2 border-accent bg-page px-3 py-2">
            <p className="font-semibold wrap-anywhere">{row.title}</p>
            <dl className="mt-1 space-y-0.5">
              {row.facts.map(([label, value]) => <div key={label}><dt className="inline text-muted">{label}: </dt><dd className="inline wrap-anywhere">{value}</dd></div>)}
              <div><dt className="inline text-muted">Source: </dt><dd className="inline font-mono text-xs wrap-anywhere">{row.sourceUrl}</dd></div>
              <div><dt className="inline text-muted">Retrieved: </dt><dd className="inline"><Time iso={row.retrievedAt} /></dd></div>
            </dl>
            <p className="mt-1 flex flex-wrap gap-x-4">
              {row.to ? <Link to={row.to.path} className="text-accent underline">{row.to.label}</Link> : null}
              {row.link ? <a href={row.link} target="_blank" rel="noopener noreferrer" className="text-accent underline">Read at the source</a> : null}
            </p>
            <details className="mt-1">
              <summary className="w-fit cursor-pointer text-accent hover:underline">Raw value</summary>
              <pre tabIndex={0} aria-label="Raw value" className="mt-1 max-h-48 overflow-auto border border-line bg-panel p-2 font-mono text-xs whitespace-pre-wrap wrap-anywhere">{JSON.stringify(row.raw, null, 2)}</pre>
            </details>
          </td>
        </tr>
      ) : null}
    </>
  );
}

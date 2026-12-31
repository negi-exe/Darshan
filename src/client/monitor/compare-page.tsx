import { useQueries } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { findInstrument, INSTRUMENTS, type Instrument } from "../../shared/markets";
import { PriceChange } from "../components/price-change";
import { StatusLabel } from "../components/status";
import { Views } from "../components/views";
import { compareLink } from "../lib/commands";
import { direction, signed, type Candle } from "./data";
import { dailyQuery } from "./panels";

const MOST = 5;
const SPANS = { "1 month": 31, "6 months": 183, "1 year": 366, "2 years": 732 } as const;
type Span = keyof typeof SPANS;
const DASHES = ["", "7 3", "2 3", "10 3 2 3", "4 6"];
const WIDTH = 600;
const HEIGHT = 300;

export interface Line {
  symbol: string;
  /** Percent since the first shared day. */
  points: { time: number; value: number }[];
}
/** Starts every line on the first day that all of them have, so they can be compared. */
export function sinceShared(series: readonly { symbol: string; candles: readonly Candle[] }[], after: number): Line[] {
  const start = Math.max(after, ...series.map(({ candles }) => candles[0]?.time ?? Infinity));
  return series.map(({ symbol, candles }) => {
    const shown = candles.filter(({ time }) => time >= start);
    const first = shown[0]?.close ?? 1;
    return { symbol, points: shown.map(({ time, close }) => ({ time, value: (close / first - 1) * 100 })) };
  });
}
/** How alike two lines move from day to day: 1 together, 0 unrelated, -1 opposite. Null with too few days. */
export function correlation(a: Line, b: Line): number | null {
  const other = new Map(b.points.map(({ time, value }) => [time, value]));
  const shared = a.points.flatMap(({ time, value }) => { const match = other.get(time); return match === undefined ? [] : [[1 + value / 100, 1 + match / 100] as const]; });
  const moves = shared.slice(1).map(([x, y], index) => [x / (shared[index]?.[0] ?? x) - 1, y / (shared[index]?.[1] ?? y) - 1] as const);
  if (moves.length < 10) return null;
  const mean = (at: 0 | 1) => moves.reduce((sum, move) => sum + move[at], 0) / moves.length;
  const [mx, my] = [mean(0), mean(1)];
  const sum = (of: (x: number, y: number) => number) => moves.reduce((total, [x, y]) => total + of(x - mx, y - my), 0);
  const spread = Math.sqrt(sum((x) => x * x) * sum((_, y) => y * y));
  return spread === 0 ? null : sum((x, y) => x * y) / spread;
}

export function ComparePage() {
  const { hash } = useLocation();
  const navigate = useNavigate();
  const [span, setSpan] = useState<Span>("6 months");
  const asked = hash.slice(1).split(",").flatMap((symbol) => findInstrument(symbol) ?? []);
  const chosen = [...new Set(asked.length > 0 ? asked : ["SPY", "BTC", "GLD"].flatMap((symbol) => findInstrument(symbol) ?? []))].slice(0, MOST);
  const queries = useQueries({ queries: chosen.map(({ pair }) => dailyQuery(pair)) });
  const loaded = chosen.flatMap((instrument, index) => { const candles = queries[index]?.data?.candles; return candles ? [{ symbol: instrument.symbol, candles }] : []; });
  const end = Math.max(0, ...loaded.map(({ candles }) => candles.at(-1)?.time ?? 0));
  const lines = sinceShared(loaded, end - SPANS[span] * 86_400_000).filter(({ points }) => points.length > 1);
  const change = (next: Instrument[]) => void navigate(compareLink(next.map(({ symbol }) => symbol)));
  const waiting = queries.some(({ isPending }) => isPending);
  const from = lines[0]?.points[0]?.time;
  return (
    <div className="bg-panel px-4 py-4">
      <title>Compare | Darshan</title>
      <h1 className="text-xl font-semibold">Compare prices</h1>
      <p className="mb-3 text-sm text-muted">Change in percent since the first day they all have. Up to {MOST}.</p>
      <ul className="flex flex-wrap gap-1">
        {chosen.map((instrument, index) => (
          <li key={instrument.symbol} className="flex items-center gap-2 border border-line py-0.5 pl-2 text-sm">
            <Key index={index} /><Link to={`/chart/${instrument.symbol}`} className="font-mono text-accent hover:underline">{instrument.symbol}</Link> {instrument.name}
            <button type="button" disabled={chosen.length === 1} onClick={() => { change(chosen.filter((other) => other !== instrument)); }} className="min-h-7 px-2 hover:bg-accent-soft disabled:cursor-default disabled:text-muted"><span aria-hidden="true">×</span><span className="sr-only">Remove {instrument.name}</span></button>
          </li>
        ))}
        {chosen.length < MOST ? (
          <li>
            <label><span className="sr-only">Add one</span>
              <select value="" onChange={(event) => { const added = findInstrument(event.target.value); if (added) change([...chosen, added]); }} className="min-h-8.5 border border-line bg-panel px-1.5 text-sm">
                <option value="" disabled>Add…</option>
                {INSTRUMENTS.filter((instrument) => !chosen.includes(instrument)).map(({ symbol, name }) => <option key={symbol} value={symbol}>{symbol}, {name}</option>)}
              </select>
            </label>
          </li>
        ) : null}
      </ul>
      <div className="my-3 flex flex-wrap items-center gap-3">
        <div role="group" aria-label="Time span" className="flex gap-1">{(Object.keys(SPANS) as Span[]).map((id) => <button key={id} type="button" aria-pressed={span === id} onClick={() => { setSpan(id); }} className="min-h-8 border border-line px-2.5 text-sm hover:bg-accent-soft aria-pressed:border-accent aria-pressed:bg-accent-soft aria-pressed:text-accent">{id}</button>)}</div>
        <Views subject={{ title: `Compare ${chosen.map(({ symbol }) => symbol).join(", ")}`, to: compareLink(chosen.map(({ symbol }) => symbol)) }} views={[]} />
      </div>
      {chosen.map(({ symbol }, index) => (queries[index]?.error ? <p key={symbol} role="status" className="text-sm"><StatusLabel tone="bad">{queries[index].data ? "Update failed" : "Unavailable"}</StatusLabel> {symbol}. {queries[index].error.message} <button type="button" onClick={() => void queries[index]?.refetch()} className="min-h-6 text-accent underline">Try again<span className="sr-only"> with {symbol}</span></button></p> : null))}
      {waiting ? <p role="status" className="text-muted">Loading prices…</p> : null}
      {lines.length > 0 && from !== undefined ? (
        <>
          <Lines lines={lines} order={chosen.map(({ symbol }) => symbol)} />
          <p className="mt-1 text-sm text-muted">Since {new Date(from).toISOString().slice(0, 10)}. {from > end - (SPANS[span] - 3) * 86_400_000 ? "At least one of them has no earlier price." : ""}</p>
          <div className="mt-5 flex flex-wrap gap-x-10 gap-y-5">
            <table className="text-left text-sm">
              <caption className="pb-1 text-left font-semibold">Change</caption>
              <thead className="text-xs text-muted"><tr><th scope="col" className="pr-6 font-normal">Symbol</th><th scope="col" className="text-right font-normal">Since the start</th></tr></thead>
              <tbody>{lines.map(({ symbol, points }) => { const value = points.at(-1)?.value ?? 0; return <tr key={symbol} className="border-t border-line"><th scope="row" className="pr-6 font-mono font-normal">{symbol}</th><td className="text-right font-mono"><PriceChange direction={direction(value)}>{`${signed(value, 1)}%`}</PriceChange></td></tr>; })}</tbody>
            </table>
            {lines.length > 1 ? (
              <div className="max-w-full overflow-x-auto" tabIndex={0} role="group" aria-label="Moving together">
                <table className="text-left text-sm">
                  <caption className="pb-1 text-left font-semibold">Moving together, day by day</caption>
                  <thead className="text-xs text-muted"><tr><td />{lines.map(({ symbol }) => <th key={symbol} scope="col" className="px-3 text-right font-mono font-normal">{symbol}</th>)}</tr></thead>
                  <tbody>{lines.map((a) => <tr key={a.symbol} className="border-t border-line"><th scope="row" className="pr-3 font-mono font-normal">{a.symbol}</th>{lines.map((b) => { const value = a === b ? 1 : correlation(a, b); return <td key={b.symbol} className="px-3 text-right font-mono">{value === null ? "Too short" : signed(value).replace("+", "")}</td>; })}</tr>)}</tbody>
                </table>
                <p className="mt-1 text-xs text-muted">1 means they move together, 0 unrelated, −1 opposite.</p>
              </div>
            ) : null}
          </div>
          <p className="mt-4 text-xs text-muted wrap-anywhere">Kraken public market data, daily closes in UTC. Shares and funds are tokens that follow them, and most started trading in 2025. {[...new Set(queries.flatMap(({ data }) => data?.sourceUrl ?? []))].map((url) => <span key={url} className="mr-2 font-mono">{url}</span>)}</p>
        </>
      ) : null}
    </div>
  );
}

function Key({ index }: { index: number }) {
  return <svg aria-hidden="true" viewBox="0 0 24 8" className="h-2 w-6"><line x1="0" x2="24" y1="4" y2="4" stroke={`var(--series-${index + 1})`} strokeWidth="3" strokeDasharray={DASHES[index]} /></svg>;
}

function Lines({ lines, order }: { lines: Line[]; order: string[] }) {
  const [active, setActive] = useState<number>();
  const all = lines.flatMap(({ points }) => points);
  const [low, high] = [Math.min(...all.map(({ value }) => value)), Math.max(...all.map(({ value }) => value))];
  const [start, end] = [Math.min(...all.map(({ time }) => time)), Math.max(...all.map(({ time }) => time))];
  const pad = (high - low || 1) * 0.06;
  const x = (time: number) => ((time - start) / (end - start || 1)) * WIDTH;
  const y = (value: number) => HEIGHT - ((value - low + pad) / (high - low + 2 * pad)) * HEIGHT;
  const at = (points: Line["points"]) => (active === undefined ? undefined : points.reduce((best, point) => (Math.abs(point.time - active) < Math.abs(best.time - active) ? point : best), points[0] ?? { time: 0, value: 0 }));
  return (
    <figure>
      <figcaption className="flex min-h-6 flex-wrap gap-x-4 font-mono text-xs">
        {active === undefined ? <span className="font-sans text-muted">Point at the chart to read a day.</span> : <><span>{new Date(active).toISOString().slice(0, 10)}</span>{lines.map(({ symbol, points }) => <span key={symbol} className="inline-flex items-center gap-1"><Key index={order.indexOf(symbol)} />{symbol} {signed(at(points)?.value ?? 0, 1)}%</span>)}</>}
      </figcaption>
      <div className="flex gap-1.5">
        <svg
          role="img" aria-label={`Change in percent: ${lines.map(({ symbol, points }) => `${symbol} ${signed(points.at(-1)?.value ?? 0, 1)}%`).join(", ")}. The table below has the same numbers.`}
          viewBox={`0 0 ${WIDTH} ${HEIGHT}`} preserveAspectRatio="none" style={{ height: HEIGHT }} className="min-w-0 flex-1 border-b border-line"
          onPointerMove={(event) => { const box = event.currentTarget.getBoundingClientRect(); setActive(start + Math.min(1, Math.max(0, (event.clientX - box.left) / box.width)) * (end - start)); }}
          onPointerLeave={() => { setActive(undefined); }}
        >
          <line x1="0" x2={WIDTH} y1={y(0)} y2={y(0)} stroke="var(--muted)" vectorEffect="non-scaling-stroke" />
          {lines.map(({ symbol, points }) => <polyline key={symbol} points={points.map(({ time, value }) => `${x(time).toFixed(1)},${y(value).toFixed(1)}`).join(" ")} fill="none" stroke={`var(--series-${order.indexOf(symbol) + 1})`} strokeDasharray={DASHES[order.indexOf(symbol)]} strokeWidth="2" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />)}
          {active === undefined ? null : <line x1={x(active)} x2={x(active)} y1="0" y2={HEIGHT} stroke="var(--ink)" vectorEffect="non-scaling-stroke" />}
        </svg>
        <div aria-hidden="true" className="flex flex-col justify-between font-mono text-[0.6875rem] text-muted"><span>{signed(high, 0)}%</span><span>{signed((high + low) / 2, 0)}%</span><span>{signed(low, 0)}%</span></div>
      </div>
    </figure>
  );
}

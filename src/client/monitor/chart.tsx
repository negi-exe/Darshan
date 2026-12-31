import { useState } from "react";
import type { Point } from "./data";

/** A small trend beside a number that says the same thing. */
export function Sparkline({ values }: { values: number[] }) {
  const [low, high] = [Math.min(...values), Math.max(...values)];
  const points = values.map((value, index) => `${((index / Math.max(1, values.length - 1)) * 58 + 1).toFixed(1)},${(high === low ? 8 : 14 - ((value - low) / (high - low)) * 12).toFixed(1)}`);
  return (
    <svg aria-hidden="true" viewBox="0 0 60 16" className="inline-block h-4 w-15 align-middle text-accent">
      <polyline points={points.join(" ")} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
    </svg>
  );
}

const WIDTH = 600;

/** One series. Point at it to read a value; the table beside it has the same numbers. */
export function Chart({ points, kind, name, format, height = 150, min, max }: { points: Point[]; kind: "line" | "bars"; name: string; format: (value: number) => string; height?: number; min?: number; max?: number }) {
  const [active, setActive] = useState<number>();
  const values = points.map(({ value }) => value);
  const [first, last] = [points[0], points.at(-1)];
  if (!first || !last) return null;
  const spread = Math.max(...values) - Math.min(...values) || 1;
  const bottom = min ?? Math.min(...values) - spread * 0.08;
  const top = max ?? Math.max(...values) + spread * 0.08;
  const step = WIDTH / points.length;
  const x = (index: number) => (kind === "bars" ? (index + 0.5) * step : (index / Math.max(1, points.length - 1)) * (WIDTH - 8) + 4);
  const y = (value: number) => height - ((value - bottom) / (top - bottom)) * height;
  const shown = active === undefined ? undefined : points[active];
  return (
    <figure className="min-w-0">
      <figcaption className="flex min-h-5 justify-between gap-3 text-xs text-muted">
        <span>{name}</span>
        <span className="font-mono text-ink">{shown ? `${shown.label}  ${format(shown.value)}` : ""}</span>
      </figcaption>
      <div className="flex gap-1.5">
        <svg
          role="img"
          aria-label={`${name}, from ${format(first.value)} at ${first.label} to ${format(last.value)} at ${last.label}`}
          viewBox={`0 0 ${WIDTH} ${height}`}
          preserveAspectRatio="none"
          style={{ height }}
          className="min-w-0 flex-1 border-b border-line"
          onPointerMove={(event) => {
            const box = event.currentTarget.getBoundingClientRect();
            const at = (event.clientX - box.left) / box.width;
            setActive(Math.min(points.length - 1, Math.max(0, kind === "bars" ? Math.floor(at * points.length) : Math.round(at * (points.length - 1)))));
          }}
          onPointerLeave={() => { setActive(undefined); }}
        >
          <line x1="0" x2={WIDTH} y1={height / 2} y2={height / 2} stroke="var(--line)" vectorEffect="non-scaling-stroke" />
          {kind === "line" ? (
            <polyline points={points.map(({ value }, index) => `${x(index).toFixed(1)},${y(value).toFixed(1)}`).join(" ")} fill="none" stroke="var(--accent)" strokeWidth="2" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
          ) : (
            points.map(({ value }, index) => <rect key={index} x={index * step + step * 0.12} width={step * 0.76} y={y(value)} height={Math.max(0, height - y(value))} fill="var(--accent)" />)
          )}
          {active === undefined || !shown ? null : <line x1={x(active)} x2={x(active)} y1="0" y2={height} stroke="var(--ink)" vectorEffect="non-scaling-stroke" />}
        </svg>
        <div aria-hidden="true" className="flex flex-col justify-between font-mono text-[0.6875rem] text-muted">
          <span>{format(top)}</span><span>{format((top + bottom) / 2)}</span><span>{format(bottom)}</span>
        </div>
      </div>
      <div aria-hidden="true" className="flex justify-between pr-12 font-mono text-[0.6875rem] text-muted"><span>{first.label}</span><span>{last.label}</span></div>
    </figure>
  );
}

import type { Direction } from "../monitor/data";

const LOOK: Record<Direction, { className: string; mark: string }> = {
  up: { className: "text-good", mark: "▲" },
  down: { className: "text-bad", mark: "▼" },
  flat: { className: "text-muted", mark: "" },
};

/** The arrow and the sign carry the meaning. Color only repeats it. */
export function PriceChange({ direction, children }: { direction: Direction; children: string }) {
  const { className, mark } = LOOK[direction];
  return <span className={`whitespace-nowrap ${className}`}>{mark ? <span aria-hidden="true" className="mr-0.5 text-[0.7em]">{mark}</span> : null}{children}</span>;
}

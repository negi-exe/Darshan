import type { IndicatorType } from "../../shared/indicator";

/** Each kind has its own shape as well as its color. */
export const LOOKS = {
  domain: { shape: "ellipse", color: "--series-1", points: null },
  ip: { shape: "rectangle", color: "--series-2", points: "2,2 14,2 14,14 2,14" },
  asn: { shape: "diamond", color: "--series-3", points: "8,1 15,8 8,15 1,8" },
  cve: { shape: "triangle", color: "--series-5", points: "8,1 15,14 1,14" },
  url: { shape: "hexagon", color: "--series-4", points: "4,2 12,2 15,8 12,14 4,14 1,8" },
  hash: { shape: "pentagon", color: "--muted", points: "8,1 15,6 12,15 4,15 1,6" },
  org: { shape: "octagon", color: "--accent", points: "5,1 11,1 15,5 15,11 11,15 5,15 1,11 1,5" },
} as const satisfies Record<IndicatorType, { shape: string; color: string; points: string | null }>;

const FILL = { "--series-1": "fill-[var(--series-1)]", "--series-2": "fill-[var(--series-2)]", "--series-3": "fill-[var(--series-3)]", "--series-4": "fill-[var(--series-4)]", "--series-5": "fill-[var(--series-5)]", "--muted": "fill-muted", "--accent": "fill-accent" } as const;

export function Shape({ type }: { type: IndicatorType }) {
  const { points, color } = LOOKS[type];
  const className = `${FILL[color]} stroke-ink`;
  return <svg aria-hidden="true" viewBox="0 0 16 16" className="inline-block size-3.5 shrink-0">{points ? <polygon points={points} className={className} /> : <circle cx="8" cy="8" r="7" className={className} />}</svg>;
}

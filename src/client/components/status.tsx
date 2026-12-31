type Tone = "good" | "warn" | "bad" | "neutral";

const TONES: Record<Tone, { className: string; path: string }> = {
  good: { className: "text-good", path: "M3.5 8.5l3 3 6-7" },
  warn: { className: "text-warn", path: "M8 3v6.5M8 12.2v.3" },
  bad: { className: "text-bad", path: "M4 4l8 8M12 4l-8 8" },
  neutral: { className: "text-muted", path: "M4 8h8" },
};

/** Status is never shown by color alone: there is always an icon and a word. */
export function StatusLabel({ tone, children }: { tone: Tone; children: string }) {
  const { className, path } = TONES[tone];
  return (
    <span className={`inline-flex items-center gap-1.5 font-medium ${className}`}>
      <svg aria-hidden="true" viewBox="0 0 16 16" className="size-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="square" strokeLinejoin="miter" shapeRendering="crispEdges">
        <path d={path} />
      </svg>
      {children}
    </span>
  );
}

import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router";
import type { Indicator } from "../../shared/indicator";
import { findPivots, readTrail, trailTo } from "../lib/pivots";
import { readResultsHash, resultsLink } from "../lib/results-link";

/** Opens another indicator and remembers how the analyst got there. */
export function PivotLink({ indicator, text }: { indicator: Indicator; text?: string }) {
  const location = useLocation();
  const here = location.pathname === "/results" ? readResultsHash(location.hash) : undefined;
  return (
    <Link to={resultsLink(indicator)} state={trailTo(readTrail(location.state), here?.ok ? here.indicator : undefined, indicator)} className="text-accent underline wrap-anywhere">
      {text ?? indicator.value}
    </Link>
  );
}

/** A source's value, with the indicators in it made into links. Always rendered as text. */
export function Value({ value, sourceId, current }: { value: string; sourceId: string; current: Indicator }) {
  return findPivots(value, sourceId, current).map(({ text, indicator }, index) => (indicator ? <PivotLink key={index} indicator={indicator} text={text} /> : text));
}

export function Trail({ current }: { current: Indicator }) {
  const trail = readTrail(useLocation().state);
  if (trail.length === 0) return null;
  return (
    <nav aria-label="Trail" className="mb-3 text-sm">
      <ol className="flex flex-wrap gap-x-2 gap-y-1">
        {trail.map((step) => (
          <li key={step.value} className="max-w-full truncate after:ml-2 after:text-muted after:content-['>'/'']">
            <PivotLink indicator={step} text={step.value.length > 40 ? `${step.value.slice(0, 40)}…` : step.value} />
          </li>
        ))}
        <li aria-current="page" className="max-w-full truncate text-muted">{current.value.length > 40 ? `${current.value.slice(0, 40)}…` : current.value}</li>
      </ol>
    </nav>
  );
}

export function CopyButton({ text, label }: { text: string; label: string }) {
  const [result, setResult] = useState<"copied" | "failed">();
  useEffect(() => {
    if (!result) return;
    const timer = setTimeout(() => { setResult(undefined); }, 2_000);
    return () => { clearTimeout(timer); };
  }, [result]);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setResult("copied");
    } catch {
      setResult("failed");
    }
  };
  return (
    <button type="button" onClick={() => void copy()} aria-label={result === "copied" ? `Copied ${label}` : result === "failed" ? `Could not copy ${label}` : `Copy ${label}`} className="min-h-6 shrink-0 text-sm text-accent hover:underline">
      {result === "copied" ? "Copied" : result === "failed" ? "Not copied" : "Copy"}
    </button>
  );
}

import { useQuery } from "@tanstack/react-query";
import { useId, useState, type ReactNode } from "react";
import { SaveButton } from "../cases/saver";
import type { Indicator } from "../../shared/indicator";
import type { Finding, LookupResponse, SourceInfo } from "../../shared/lookup";
import { ApiError } from "../lib/api";
import { meanings } from "../lib/glossary";
import { lookupQuery } from "../lib/queries";
import { DetailDrawer } from "./detail-drawer";
import { CopyButton, Value } from "./pivot-link";
import { StatusLabel } from "./status";
import { describeAge, Time } from "./time";

/** True once the main source gave a fresh answer, so its stand-in can rest. */
export const answered = (data: LookupResponse | undefined) => data !== undefined && "findings" in data && !data.stale;

/** `main` is the source this one stands in for, when that one is in use. */
export function SourcePanel({ source, indicator, main }: { source: SourceInfo; indicator: Indicator; main?: SourceInfo | undefined }) {
  // Reads the main source's own request. It never starts one.
  const mainLookup = useQuery({ ...lookupQuery(main?.id ?? source.id, indicator), enabled: false });
  const [chosen, setAsked] = useState(false);
  const mainFailed = mainLookup.isError || (mainLookup.data !== undefined && !answered(mainLookup.data));
  const [needed, setNeeded] = useState(false);
  // Stays asked while the main source is being tried again.
  if (main && mainFailed && !mainLookup.isFetching && !needed) setNeeded(true);
  const asked = chosen || (main ? needed : !source.manualOnly);
  const lookup = useQuery({ ...lookupQuery(source.id, indicator), enabled: asked });
  const heading = useId();
  const retry = () => void lookup.refetch();

  return (
    <section aria-labelledby={heading} aria-busy={lookup.isFetching} className="border border-line bg-panel">
      <header className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-line px-4 py-3">
        <h2 id={heading} className="font-semibold">
          {source.name}
        </h2>
        <div role="status">{asked ? <PanelStatus loading={lookup.isFetching} data={lookup.data} error={lookup.error} /> : main && !answered(mainLookup.data) ? <span className="text-muted">Standing by</span> : <StatusLabel tone="neutral">Not asked</StatusLabel>}</div>
      </header>
      <p className="max-w-prose px-4 pt-2 text-sm text-muted">{source.description}</p>
      {!asked ? (
        <Message action={<ActionButton onClick={() => { setAsked(true); }}>Ask {source.name}</ActionButton>}>
          {!main ? "This source allows few lookups, so it only runs when you ask." : answered(mainLookup.data) ? `${main.name} answered, so this stand-in was not needed. It allows few lookups.` : `This will be asked if ${main.name} does not answer.`}
        </Message>
      ) : lookup.isFetching ? (
        <Skeleton />
      ) : lookup.error ? (
        <RequestProblem error={lookup.error} onRetry={retry} />
      ) : lookup.data ? (
        <PanelBody data={lookup.data} source={source} indicator={indicator} onRetry={retry} />
      ) : null}
    </section>
  );
}

function PanelStatus({ loading, data, error }: { loading: boolean; data: LookupResponse | undefined; error: Error | null }) {
  if (loading) return <span className="text-muted">Asking…</span>;
  if (error) return <StatusLabel tone="bad">Failed</StatusLabel>;
  if (!data) return null;
  switch (data.status) {
    case "rate_limited":
      return <StatusLabel tone="warn">Rate limited</StatusLabel>;
    case "unavailable":
      return <StatusLabel tone="bad">Unavailable</StatusLabel>;
    case "not_configured":
      return <StatusLabel tone="neutral">Not set up</StatusLabel>;
    default:
      if (data.stale) return <StatusLabel tone="warn">Old answer</StatusLabel>;
      if (data.warnings.length > 0) return <StatusLabel tone="warn">Partial answer</StatusLabel>;
      if (data.status === "empty") return <StatusLabel tone="neutral">Nothing found</StatusLabel>;
      return <StatusLabel tone="good">{`${data.findings.length} ${data.findings.length === 1 ? "finding" : "findings"}`}</StatusLabel>;
  }
}

function PanelBody({ data, source, indicator, onRetry }: { data: LookupResponse; source: SourceInfo; indicator: Indicator; onRetry: () => void }) {
  if (!("findings" in data)) {
    if (data.status === "not_configured") return <Message>{data.message}</Message>;
    return (
      <Message action={<ActionButton onClick={onRetry}>Try again</ActionButton>}>
        {data.message} {data.retryAt ? <>It can be asked again at <Time iso={data.retryAt} />.</> : null}{" "}
        This says nothing about the target.
        {data.sourceUrl && source.linksOpen ? <> You can also <SourceLink href={data.sourceUrl}>open it at the source</SourceLink>.</> : null}
      </Message>
    );
  }
  return (
    <>
      {data.stale ? (
        <Banner action={<ActionButton onClick={onRetry}>Try again</ActionButton>}>
          {data.stale.message} This answer is from {describeAge(data.retrievedAt)} and may have changed.
          {data.stale.retryAt ? <> The source can be asked again at <Time iso={data.stale.retryAt} />.</> : null}
        </Banner>
      ) : null}
      {data.warnings.length > 0 ? (
        <Banner action={<ActionButton onClick={onRetry}>Try again</ActionButton>}>
          This answer is incomplete.
          <ul className="mt-1 list-disc pl-5">
            {data.warnings.map((warning) => (
              <li key={warning}>{warning}</li>
            ))}
          </ul>
        </Banner>
      ) : null}
      {data.notes.map((note) => (
        <p key={note} className="max-w-prose px-4 pt-3">
          {note}
        </p>
      ))}
      {data.findings.length > 0 ? (
        <Findings findings={data.findings} source={source} indicator={indicator} />
      ) : (
        <p className="max-w-prose px-4 py-3">The source answered and has nothing on this. That does not mean it is safe.</p>
      )}
      <footer className="border-t border-line px-4 py-2.5 text-sm text-muted">
        Retrieved <Time iso={data.retrievedAt} /> ({describeAge(data.retrievedAt)}{data.cached ? ", from Darshan’s cache" : ""}).{" "}
        {source.linksOpen ? <SourceLink href={data.sourceUrl}>Open at source</SourceLink> : null}
      </footer>
    </>
  );
}

const FIRST = 12;

function Findings({ findings, source, indicator }: { findings: Finding[]; source: SourceInfo; indicator: Indicator }) {
  const [all, setAll] = useState(false);
  const [filter, setFilter] = useState("");
  const [open, setOpen] = useState<Finding>();
  const words = filter.trim().toLowerCase();
  const matching = words ? findings.filter(({ title, value }) => `${title} ${value}`.toLowerCase().includes(words)) : findings;
  // One hidden finding is not worth a button.
  const shown = all || matching.length <= FIRST + 1 ? matching : matching.slice(0, FIRST);
  const terms = meanings(shown.map(({ title }) => title));
  return (
    <>
      {findings.length > FIRST + 1 ? (
        <div className="flex flex-wrap items-center gap-3 px-4 pt-3 pb-1 text-sm">
          <label className="flex items-center gap-2">
            Filter<span className="sr-only"> {source.name} findings</span>
            <input type="text" value={filter} onChange={(event) => { setFilter(event.target.value); }} maxLength={100} autoComplete="off" spellCheck={false} className="min-h-8 w-44 border border-muted bg-page px-2" />
          </label>
          <span aria-live="polite" className="text-muted">{words ? `${matching.length} of ${findings.length} match` : ""}</span>
        </div>
      ) : null}
      <ul>
        {shown.map((finding, index) => (
          <li key={index} className="grid gap-x-6 gap-y-0.5 border-line px-4 py-2 not-first:border-t sm:grid-cols-[11rem_minmax(0,1fr)_auto]">
            <span className="text-sm text-muted sm:pt-px">{finding.title}</span>
            <span className="min-w-0 font-mono text-[0.875em] wrap-anywhere"><Value value={finding.value} sourceId={source.id} current={indicator} /></span>
            <span className="flex gap-3">
              <SaveButton finding={{ ...finding, sourceId: source.id }} />
              <CopyButton text={finding.value} label={`${finding.title} ${finding.value.slice(0, 80)}`} />
              <button type="button" aria-haspopup="dialog" onClick={() => { setOpen(finding); }} className="min-h-6 text-sm text-accent hover:underline">
                Details<span className="sr-only"> of {finding.title} {finding.value.slice(0, 80)}</span>
              </button>
            </span>
          </li>
        ))}
      </ul>
      {words && matching.length === 0 ? <p className="px-4 py-3">No finding here has those letters.</p> : null}
      {shown.length < matching.length || (all && matching.length > FIRST + 1) ? (
        <div className="border-t border-line px-4 py-2.5"><ActionButton onClick={() => { setAll(!all); }}>{all ? "Show fewer" : `Show all ${matching.length}`}</ActionButton></div>
      ) : null}
      {terms.length > 0 ? (
        <details className="border-t border-line px-4 py-2 text-sm">
          <summary className="min-h-6 w-fit cursor-pointer text-accent hover:underline">What these mean<span className="sr-only">: {source.name}</span></summary>
          <dl className="mt-1 max-w-prose space-y-1">{terms.map(([term, meaning]) => <div key={term}><dt className="inline font-medium">{term}: </dt><dd className="inline text-muted">{meaning}</dd></div>)}</dl>
        </details>
      ) : null}
      {open ? <DetailDrawer finding={open} value={<Value value={open.value} sourceId={source.id} current={indicator} />} linksOpen={source.linksOpen} onClose={() => { setOpen(undefined); }} /> : null}
    </>
  );
}

/** Built by the Worker from fixed hostnames, so it is always a third party and never the target. */
function SourceLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className="text-accent underline">
      {children}
    </a>
  );
}

function RequestProblem({ error, onRetry }: { error: Error; onRetry: () => void }) {
  const signedOut = error instanceof ApiError && error.kind === "signed_out";
  return (
    <Message
      action={
        <ActionButton onClick={signedOut ? () => { window.location.reload(); } : onRetry}>
          {signedOut ? "Reload to sign in" : "Try again"}
        </ActionButton>
      }
    >
      {error instanceof ApiError ? error.message : "Something went wrong on this page."} This says nothing about the target.
    </Message>
  );
}

function Message({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="px-4 py-3">
      <p className="max-w-prose">{children}</p>
      {action ? <div className="mt-2.5">{action}</div> : null}
    </div>
  );
}

function Banner({ children, action }: { children: ReactNode; action: ReactNode }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3 border-b border-l-4 border-line border-l-warn px-4 py-3">
      <div className="max-w-prose">{children}</div>
      {action}
    </div>
  );
}

function ActionButton({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="min-h-9 border border-line px-3 font-medium text-accent hover:bg-accent-soft">
      {children}
    </button>
  );
}

function Skeleton() {
  return (
    <div aria-hidden="true" className="space-y-3 px-4 py-4 motion-safe:animate-pulse">
      {["w-1/2", "w-2/3", "w-2/5"].map((width) => (
        <div key={width} className={`h-3.5 bg-line ${width}`} />
      ))}
    </div>
  );
}

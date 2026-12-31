import { useQuery } from "@tanstack/react-query";
import { useId, useState, type ReactNode } from "react";
import type { Indicator } from "../../shared/indicator";
import type { Finding, LookupResponse, SourceInfo } from "../../shared/lookup";
import { ApiError } from "../lib/api";
import { lookupQuery } from "../lib/queries";
import { StatusLabel } from "./status";
import { describeAge, Time } from "./time";

export function SourcePanel({ source, indicator }: { source: SourceInfo; indicator: Indicator }) {
  const [asked, setAsked] = useState(!source.manualOnly);
  const lookup = useQuery({ ...lookupQuery(source.id, indicator), enabled: asked });
  const heading = useId();
  const retry = () => void lookup.refetch();

  return (
    <section aria-labelledby={heading} aria-busy={lookup.isFetching} className="border border-line bg-panel">
      <header className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-line px-4 py-3">
        <h2 id={heading} className="font-semibold">
          {source.name}
        </h2>
        <div role="status">{asked ? <PanelStatus loading={lookup.isFetching} data={lookup.data} error={lookup.error} /> : <StatusLabel tone="neutral">Not asked</StatusLabel>}</div>
      </header>
      {!asked ? (
        <Message action={<ActionButton onClick={() => { setAsked(true); }}>Ask {source.name}</ActionButton>}>
          This source allows few lookups, so it only runs when you ask.
        </Message>
      ) : lookup.isFetching ? (
        <Skeleton />
      ) : lookup.error ? (
        <RequestProblem error={lookup.error} onRetry={retry} />
      ) : lookup.data ? (
        <PanelBody data={lookup.data} source={source} onRetry={retry} />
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

function PanelBody({ data, source, onRetry }: { data: LookupResponse; source: SourceInfo; onRetry: () => void }) {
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
        <Findings findings={data.findings} linksOpen={source.linksOpen} />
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

function Findings({ findings, linksOpen }: { findings: Finding[]; linksOpen: boolean }) {
  return (
    <ul>
      {findings.map((finding, index) => (
        <li key={index} className="grid gap-x-6 gap-y-0.5 border-line px-4 py-2 not-first:border-t sm:grid-cols-[11rem_minmax(0,1fr)]">
          <span className="text-sm text-muted sm:pt-px">{finding.title}</span>
          <div className="min-w-0">
            <span className="font-mono text-[0.875em] wrap-anywhere">{finding.value}</span>
            <details className="text-sm">
              <summary className="w-fit cursor-pointer text-accent hover:underline">
                Source<span className="sr-only"> of {finding.title} {finding.value}</span>
              </summary>
              <p className="mt-1 wrap-anywhere">
                {finding.sourceName}, <Time iso={finding.retrievedAt} />
                <br />
                <span className="font-mono">
                  {linksOpen ? <SourceLink href={finding.sourceUrl}>{finding.sourceUrl}</SourceLink> : finding.sourceUrl}
                </span>
                {linksOpen ? null : " (for programs, does not open in a browser)"}
              </p>
              <pre tabIndex={0} aria-label="Raw value" className="mt-1.5 max-h-72 overflow-auto border border-line bg-page p-2 font-mono text-xs">
                {JSON.stringify(finding.raw, null, 2)}
              </pre>
            </details>
          </div>
        </li>
      ))}
    </ul>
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

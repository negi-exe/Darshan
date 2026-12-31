import { useEffect, useRef, type ReactNode } from "react";
import type { Finding } from "../../shared/lookup";
import { CopyButton } from "./pivot-link";
import { Time } from "./time";

/** One finding in full, on the right. The browser handles focus, Escape and the page behind it. */
export function DetailDrawer({ finding, value, linksOpen, onClose }: { finding: Finding; value: ReactNode; linksOpen: boolean; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { dialog.current?.showModal(); }, []);
  return (
    <dialog
      ref={dialog}
      aria-label="Finding details"
      onClose={onClose}
      onClick={(event) => {
        // The dialog itself is only hit outside its content. A link inside leaves for another search.
        if (event.target === dialog.current || (event.target as Element).closest("a:not([target])")) dialog.current?.close();
      }}
      className="fixed inset-y-0 right-0 left-auto m-0 h-dvh max-h-none w-full max-w-md border-l border-line bg-panel text-ink backdrop:bg-black/50"
    >
      <div className="flex min-h-full flex-col gap-4 p-4">
        <div className="flex items-baseline justify-between gap-4">
          <h2 className="font-semibold">{finding.title}</h2>
          <button type="button" onClick={() => dialog.current?.close()} className="min-h-9 border border-line px-3 font-medium text-accent hover:bg-accent-soft">Close</button>
        </div>
        <div>
          <p className="font-mono text-[0.875em] wrap-anywhere">{value}</p>
          <CopyButton text={finding.value} label="this value" />
        </div>
        <dl className="space-y-2">
          <div><dt className="text-sm text-muted">Source</dt><dd>{finding.sourceName}</dd></div>
          <div><dt className="text-sm text-muted">Retrieved</dt><dd><Time iso={finding.retrievedAt} /></dd></div>
          <div>
            <dt className="text-sm text-muted">Address</dt>
            <dd className="font-mono text-[0.875em] wrap-anywhere">
              {linksOpen ? <a href={finding.sourceUrl} target="_blank" rel="noopener noreferrer" className="text-accent underline">{finding.sourceUrl}</a> : finding.sourceUrl}
            </dd>
            {linksOpen ? null : <dd className="text-sm text-muted">For programs. It does not open in a browser.</dd>}
          </div>
        </dl>
        <div>
          <h3 className="text-sm text-muted">Raw value</h3>
          <pre tabIndex={0} aria-label="Raw value" className="mt-1 overflow-auto border border-line bg-page p-2 font-mono text-xs whitespace-pre-wrap wrap-anywhere">{JSON.stringify(finding.raw, null, 2)}</pre>
        </div>
      </div>
    </dialog>
  );
}

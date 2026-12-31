import { ApiError } from "../lib/api";
import { StatusLabel } from "./status";

export function ErrorNotice({ title, error, onRetry }: { title: string; error: Error; onRetry: () => void }) {
  const signedOut = error instanceof ApiError && error.kind === "signed_out";
  return (
    <div role="alert" className="border-l-4 border-bad bg-panel px-4 py-3">
      <StatusLabel tone="bad">{title}</StatusLabel>
      <p className="mt-1 max-w-prose">{error instanceof ApiError ? error.message : "Something went wrong on this page."}</p>
      {error instanceof ApiError && error.requestId ? (
        <p className="mt-1 text-sm text-muted">
          Request id <span className="font-mono wrap-anywhere">{error.requestId}</span>
        </p>
      ) : null}
      <button
        type="button"
        onClick={
          signedOut
            ? () => {
                window.location.reload();
              }
            : onRetry
        }
        className="mt-3 min-h-9 border border-line px-3 font-medium text-accent hover:bg-accent-soft"
      >
        {signedOut ? "Reload to sign in" : "Try again"}
      </button>
    </div>
  );
}

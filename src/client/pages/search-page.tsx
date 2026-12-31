import { useQuery } from "@tanstack/react-query";
import { ErrorNotice } from "../components/error-notice";
import { typeName } from "../lib/indicator-names";
import { sourcesQuery } from "../lib/queries";

export function SearchPage() {
  const sources = useQuery(sourcesQuery);
  const usable = sources.data?.sources.filter((source) => source.configured);
  return (
    <>
      <title>Search | Darshan</title>
      <div className="max-w-5xl">
        <h1 className="text-2xl font-semibold">Search</h1>
        <p className="mt-2 max-w-prose">
          Paste an indicator as you found it. Defanged forms such as <span className="font-mono text-[0.875em]">hxxps://example[.]com</span>{" "}
          work. Darshan only asks the third-party sources below. It never contacts the target itself.
        </p>
        <h2 className="mt-7 font-semibold">Sources</h2>
        <div className="mt-2">
          {sources.error ? <ErrorNotice title="Sources could not be loaded" error={sources.error} onRetry={() => void sources.refetch()} /> : null}
          {sources.isPending ? <p role="status" className="text-muted">Loading sources…</p> : null}
          {usable ? (
            <dl className="border-b border-line bg-panel">
              {usable.map((source) => (
                <div key={source.id} className="grid gap-x-6 gap-y-1 border-t border-line px-4 py-3 sm:grid-cols-[12rem_minmax(0,1fr)]">
                  <dt className="font-medium">{source.name}</dt>
                  <dd>
                    {source.description}{" "}
                    <span className="text-muted">Covers: {source.accepts.map((type) => typeName(type)).join(", ")}.</span>{" "}
                    <a href={source.termsUrl} target="_blank" rel="noopener noreferrer" className="text-accent underline">
                      Terms<span className="sr-only"> of {source.name}</span>
                    </a>
                  </dd>
                </div>
              ))}
            </dl>
          ) : null}
        </div>
      </div>
    </>
  );
}

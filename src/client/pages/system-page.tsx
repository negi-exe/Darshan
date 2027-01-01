import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { Link } from "react-router";
import type { Session, SystemStatus } from "../../shared/api";
import { ErrorNotice } from "../components/error-notice";
import { StatusLabel } from "../components/status";
import { Time } from "../components/time";
import { GuestPasses } from "../guests/guests";
import { sessionQuery, systemQuery } from "../lib/queries";

function Row({ name, status, children }: { name: string; status: ReactNode; children: ReactNode }) {
  return (
    <div className="grid gap-x-6 gap-y-1 border-t border-line px-4 py-4 sm:grid-cols-[8rem_9rem_minmax(0,1fr)]">
      <dt className="font-semibold">{name}</dt>
      <dd>{status}</dd>
      <dd className="max-w-prose min-w-0">{children}</dd>
    </div>
  );
}

function SignInRow({ session }: { session: Session }) {
  return session.signInMethod === "github" ? (
    <Row name="Sign-in" status={<StatusLabel tone="good">Protected</StatusLabel>}>
      GitHub confirmed that you are <span className="wrap-anywhere">{session.login}</span>, the owner. Every page, file and API route
      needs a session, yours or a guest’s.
    </Row>
  ) : (
    <Row name="Sign-in" status={<StatusLabel tone="warn">Local only</StatusLabel>}>
      You are on a development server, signed in as <span className="wrap-anywhere">{session.login}</span> without a check. This
      shortcut does not exist in deployed builds.
    </Row>
  );
}

function DatabaseRow({ database }: { database: SystemStatus["database"] }) {
  if (database.status === "unavailable") {
    return (
      <Row name="Database" status={<StatusLabel tone="bad">Unavailable</StatusLabel>}>
        The database did not answer. It may be missing from the Worker’s settings, or today’s free allowance may be used up. The
        allowance resets at 00:00 UTC.
      </Row>
    );
  }
  const command = <code className="font-mono text-[0.875em]">npm run db:remote</code>;
  return (
    <Row
      name="Database"
      status={database.status === "ready" ? <StatusLabel tone="good">Up to date</StatusLabel> : <StatusLabel tone="warn">Needs update</StatusLabel>}
    >
      {database.status === "behind" ? (
        <p>
          This version needs <span className="font-mono text-[0.875em] wrap-anywhere">{database.latestMigration}</span>. Run {command} to
          apply it.
        </p>
      ) : null}
      {database.appliedMigrations.length > 0 ? (
        <table className="w-full text-left">
          <caption className="sr-only">Applied database migrations</caption>
          <thead className="text-sm text-muted">
            <tr>
              <th scope="col" className="pr-4 pb-1 font-normal">Migration</th>
              <th scope="col" className="pb-1 font-normal">Applied</th>
            </tr>
          </thead>
          <tbody>
            {database.appliedMigrations.map((migration) => (
              <tr key={migration.name} className="align-top">
                <td className="py-0.5 pr-4 font-mono text-[0.875em] whitespace-nowrap">{migration.name}</td>
                <td className="py-0.5"><Time iso={migration.appliedAt} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p>No migrations have been applied yet.</p>
      )}
    </Row>
  );
}

export function SystemPage() {
  const session = useQuery(sessionQuery);
  const system = useQuery(systemQuery);
  const error = session.error ?? system.error;
  const retry = () => {
    void session.refetch();
    void system.refetch();
  };

  return (
    <>
      <title>System status | Darshan</title>
      <div className="flex max-w-5xl flex-wrap items-end justify-between gap-3">
        <h1 className="text-2xl font-semibold">System status</h1>
        <button
          type="button"
          onClick={retry}
          disabled={system.isFetching}
          className="min-h-9 border border-line bg-panel px-3 font-medium text-accent hover:bg-accent-soft disabled:cursor-default disabled:text-muted"
        >
          {system.isFetching ? "Checking…" : "Check again"}
        </button>
      </div>
      <div className="mt-5 max-w-5xl">
        {error ? <ErrorNotice title="Status could not be loaded" error={error} onRetry={retry} /> : null}
        {!error && (!session.data || !system.data) ? (
          <p role="status" className="border-y border-line bg-panel px-4 py-4 text-muted">
            Checking sign-in and database…
          </p>
        ) : null}
        {!error && session.data && system.data ? (
          <>
            <dl className="border-b border-line bg-panel">
              <SignInRow session={session.data} />
              <DatabaseRow database={system.data.database} />
            </dl>
            <p className="mt-3 text-sm text-muted">
              Checked <Time iso={system.data.checkedAt} />
            </p>
            <p className="mt-3"><Link to="/sources" className="text-accent underline">See how each source is doing</Link></p>
          </>
        ) : null}
      </div>
      {!error && session.data && system.data ? <GuestPasses /> : null}
    </>
  );
}

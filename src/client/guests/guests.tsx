import { useMutation, useQuery } from "@tanstack/react-query";
import { useState, type ReactNode, type SubmitEvent } from "react";
import { madePassSchema, MOST_PASSES, PASS_DAYS, passesSchema, type Pass } from "../../shared/guests";
import { ErrorNotice } from "../components/error-notice";
import { Time } from "../components/time";
import { ApiError, apiAsk, apiGet, apiPost } from "../lib/api";
import { queryClient, sessionQuery } from "../lib/queries";

/** True once the server has said that this is the owner. The server refuses guests whatever this says. */
export function useOwner(): boolean {
  const { data } = useQuery(sessionQuery);
  return data !== undefined && data.signInMethod !== "guest";
}

/** For pages that are not part of a guest pass. */
export function OwnerOnly({ children }: { children: ReactNode }) {
  const { data } = useQuery(sessionQuery);
  if (data?.signInMethod !== "guest") return children;
  return (
    <div className="max-w-prose">
      <title>Not in your guest pass | Darshan</title>
      <h1 className="text-2xl font-semibold">Not in your guest pass</h1>
      <p className="mt-2">This page belongs to the owner. The map, monitor, markets, weather, buzz and lookups are yours to use.</p>
    </div>
  );
}

const KEY = ["guests"];
const message = (error: unknown) => (error instanceof ApiError ? error.message : "Something went wrong. Try again.");
const button = "min-h-9 border border-line bg-panel px-3 font-medium text-accent hover:bg-accent-soft disabled:cursor-default disabled:text-muted";

export function GuestPasses() {
  const { data, error, refetch } = useQuery({ queryKey: KEY, queryFn: ({ signal }) => apiGet("/api/guests", passesSchema, signal), staleTime: 30_000 });
  const [name, setName] = useState("");
  const [days, setDays] = useState<(typeof PASS_DAYS)[number]>(30);
  const make = useMutation({
    mutationFn: () => apiAsk("/api/guests", { name, days }, madePassSchema),
    onSuccess: ({ passes }) => { queryClient.setQueryData(KEY, { passes }); setName(""); },
  });
  const submit = (event: SubmitEvent<HTMLFormElement>) => { event.preventDefault(); make.mutate(); };
  return (
    <section aria-labelledby="guests" className="mt-10 max-w-5xl">
      <h2 id="guests" className="text-lg font-semibold">Guest passes <span className="text-sm font-normal text-muted">({data?.passes.length ?? 0} of {MOST_PASSES})</span></h2>
      <p className="mt-1 max-w-prose text-muted">For people without GitHub. A guest can use the map, monitor, markets, weather, buzz and lookups. They cannot see your alerts, archive or this page, and cannot use AI.</p>
      <form aria-label="New guest pass" onSubmit={submit} className="mt-3 flex flex-wrap items-end gap-3">
        <label className="block"><span className="block text-sm text-muted">Id</span>
          <input value={name} onChange={(event) => { setName(event.target.value); }} required minLength={2} maxLength={30} pattern="[A-Za-z0-9][A-Za-z0-9_\-]*" title="Letters, numbers, dashes and underscores" autoComplete="off" autoCapitalize="none" spellCheck={false} className="min-h-9 border border-muted bg-page px-2" />
        </label>
        <label className="block"><span className="block text-sm text-muted">Works for</span>
          <select value={days} onChange={(event) => { const chosen = PASS_DAYS.find((count) => count === Number(event.target.value)); if (chosen) setDays(chosen); }} className="min-h-9 border border-muted bg-page px-2">
            {PASS_DAYS.map((count) => <option key={count} value={count}>{count} days</option>)}
          </select>
        </label>
        <button type="submit" disabled={make.isPending} className={button}>{make.isPending ? "Making…" : "Make pass"}</button>
      </form>
      {make.error ? <p role="alert" className="mt-2 text-bad">{message(make.error)}</p> : null}
      <div role="status">
        {make.data && data?.passes.some((pass) => pass.name === make.data.name) ? (
          <div className="frame mt-4 max-w-prose bg-panel px-4 py-3">
            <p className="font-semibold">Pass for {make.data.name}</p>
            <p className="mt-1 text-muted">Copy the code now. It is not kept, so it cannot be shown again. Send it privately: anyone who has it can sign in.</p>
            <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4">
              <dt className="text-muted">Id</dt><dd className="font-mono">{make.data.name}</dd>
              <dt className="text-muted">Code</dt><dd className="font-mono wrap-anywhere select-all">{make.data.code}</dd>
            </dl>
          </div>
        ) : null}
      </div>
      {error ? <div className="mt-4"><ErrorNotice title="Guest passes could not be loaded" error={error} onRetry={() => void refetch()} /></div> : null}
      {!data && !error ? <p className="mt-4 text-muted">Loading guest passes…</p> : null}
      {data?.passes.length === 0 ? <p className="mt-4 text-muted">Nobody has a guest pass.</p> : null}
      {data && data.passes.length > 0 ? <ul className="mt-4 border-b border-line bg-panel">{data.passes.map((pass) => <PassRow key={pass.id} pass={pass} />)}</ul> : null}
    </section>
  );
}

function PassRow({ pass }: { pass: Pass }) {
  const end = useMutation({ mutationFn: () => apiPost(`/api/guests/${pass.id}/end`).then(() => queryClient.invalidateQueries({ queryKey: KEY })) });
  return (
    <li className="flex flex-wrap items-center gap-x-6 gap-y-1 border-t border-line px-4 py-2">
      <span className="min-w-32 font-mono wrap-anywhere">{pass.name}</span>
      <span className="flex-1 text-sm text-muted">
        Ends <Time iso={pass.expiresAt} />. {pass.lastSignInAt ? <>Last signed in <Time iso={pass.lastSignInAt} />.</> : "Not used yet."}
      </span>
      <button type="button" disabled={end.isPending} onClick={() => { end.mutate(); }} className={button}>End pass<span className="sr-only"> for {pass.name}</span></button>
      {end.error ? <p role="alert" className="w-full text-bad">{message(end.error)}</p> : null}
    </li>
  );
}

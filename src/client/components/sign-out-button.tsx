import { useMutation, useQuery } from "@tanstack/react-query";
import { ApiError, apiPost } from "../lib/api";
import { sessionQuery } from "../lib/queries";

const failure = (error: unknown) => `You are still signed in. ${error instanceof ApiError ? error.message : "Try again."}`;

async function signOut(): Promise<void> {
  await apiPost("/api/sign-out").catch((error: unknown) => {
    // Already signed out is the result that was asked for.
    if (error instanceof ApiError && error.kind === "signed_out") return;
    throw error;
  });
  // A full load clears everything held in memory and shows the sign-in page.
  window.location.assign("/");
}

/** For the command menu. Local development has no session to end. */
export function useSignOut() {
  const { data } = useQuery(sessionQuery);
  return { possible: data !== undefined && data.signInMethod !== "local_development", run: () => signOut().then(() => undefined, failure) };
}

export function SignOutButton() {
  const leave = useMutation({ mutationFn: signOut });
  return (
    <>
      <button
        type="button"
        onClick={() => {
          leave.mutate();
        }}
        disabled={leave.isPending || leave.isSuccess}
        className="min-h-8 border border-line px-2 font-medium text-accent hover:bg-accent-soft disabled:cursor-default disabled:text-muted"
      >
        {leave.isPending ? "Signing out…" : "Sign out"}
      </button>
      {leave.isError ? <p role="alert" className="w-full text-bad">{failure(leave.error)}</p> : null}
    </>
  );
}

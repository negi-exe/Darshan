import { useMutation } from "@tanstack/react-query";
import { ApiError, apiPost } from "../lib/api";

export function SignOutButton() {
  const signOut = useMutation({
    mutationFn: () =>
      apiPost("/api/sign-out").catch((error: unknown) => {
        // Already signed out is the result that was asked for.
        if (error instanceof ApiError && error.kind === "signed_out") return;
        throw error;
      }),
    onSuccess: () => {
      // A full load clears everything held in memory and shows the sign-in page.
      window.location.assign("/");
    },
  });
  return (
    <>
      <button
        type="button"
        onClick={() => {
          signOut.mutate();
        }}
        disabled={signOut.isPending || signOut.isSuccess}
        className="min-h-8 border border-line px-2 font-medium text-accent hover:bg-accent-soft disabled:cursor-default disabled:text-muted"
      >
        {signOut.isPending ? "Signing out…" : "Sign out"}
      </button>
      {signOut.isError ? (
        <p role="alert" className="w-full text-bad">
          You are still signed in. {signOut.error instanceof ApiError ? signOut.error.message : "Try again."}
        </p>
      ) : null}
    </>
  );
}

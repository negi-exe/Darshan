import { useMutation, useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import type { Indicator } from "../../shared/indicator";
import { checksFor } from "../../shared/watchlist";
import { useOwner } from "../guests/guests";
import { ApiError } from "../lib/api";
import { findItem, watchIndicator, watchlistQuery } from "./data";

/** For what can be checked daily: domains and CVEs. */
export function WatchButton({ indicator }: { indicator: Indicator }) {
  const owner = useOwner();
  const possible = owner && checksFor(indicator.type).length > 0;
  const { data, error } = useQuery({ ...watchlistQuery, enabled: possible });
  const watch = useMutation({ mutationFn: watchIndicator });
  if (!possible) return null;
  const on = findItem(data, indicator) !== undefined;
  const failed = watch.error ?? (data ? null : error);
  return (
    <>
      {on ? <Link to="/watchlist" className="text-accent underline">{watch.isPending ? "On your watchlist. Making the first check…" : "On your watchlist"}</Link> : (
        <button type="button" disabled={!data || watch.isPending} onClick={() => { watch.mutate(indicator); }} className="min-h-6 text-sm text-accent hover:underline disabled:text-muted">{watch.isPending ? "Adding…" : "Watch for changes"}</button>
      )}
      {failed ? <span role="alert" className="text-bad">{on ? "The first check could not be made here. It will be made by itself." : failed instanceof ApiError ? failed.message : "That did not work. Try again."}</span> : null}
    </>
  );
}

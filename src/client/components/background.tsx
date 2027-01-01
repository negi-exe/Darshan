import { useMutation, useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router";
import { alertsQuery } from "../alerts/data";
import { saveQuery } from "../archive/data";
import { headlinesQuery } from "../map/layers";
import { watched } from "../lib/saved";
import { CHECKS } from "../../shared/watchlist";
import { moveLinks, watchlistQuery } from "../watchlist/data";
import { ALERT_EVENT } from "../intro/mood";

const opened = new Date().toISOString();
const notified = new Set<string>();

/** Work that goes on whichever page is open: saving headlines, and saying when an alert goes off or something watched changes. */
export function Background() {
  const headlines = useQuery(headlinesQuery);
  useQuery(saveQuery(headlines.data?.items ?? []));
  const { data } = useQuery(alertsQuery);
  const [closed, setClosed] = useState<string>();
  // Only what happened since the page was opened. The number in the menu counts the rest.
  const hit = data?.hits.find(({ seen, retrievedAt }) => !seen && retrievedAt > opened);
  const list = useQuery(watchlistQuery).data;
  const change = list?.changes.find(({ seen, detectedAt }) => !seen && detectedAt > opened);
  const newest = useMemo(() => (hit ? { id: hit.id, title: hit.title, to: "/alerts", see: "See alerts" }
    : change ? { id: change.id, title: `${change.indicator.value}: ${CHECKS[change.kind].label} changed`, to: "/watchlist", see: "See what changed" } : undefined), [hit, change]);

  // Before phase 9 the watchlist was kept in the browser. Tried once each time the page is opened.
  const old = watched.use();
  const move = useMutation({ mutationFn: moveLinks });
  const { mutate, isIdle } = move;
  useEffect(() => { if (list && old.length > 0 && isIdle) mutate(old); }, [list, old, isIdle, mutate]);

  useEffect(() => {
    if (!newest || notified.has(newest.id)) return;
    notified.add(newest.id);
    window.dispatchEvent(new Event(ALERT_EVENT));
    try {
      if ("Notification" in window && Notification.permission === "granted") new Notification("Darshan alert", { body: newest.title, tag: newest.id });
    } catch {
      // Android allows notifications only from a service worker. The line on the page is still there.
    }
  }, [newest]);

  return (
    <div role="status">
      {newest && newest.id !== closed ? (
        <p className="flex flex-wrap items-center gap-x-4 border-b border-line bg-accent-soft px-3 py-1.5 text-sm">
          <strong className="font-medium">Alert</strong> <span className="min-w-0 wrap-anywhere">{newest.title}</span>
          <Link to={newest.to} className="text-accent underline">{newest.see}</Link>
          <button type="button" onClick={() => { setClosed(newest.id); }} className="min-h-6 text-accent underline">Close</button>
        </p>
      ) : null}
    </div>
  );
}

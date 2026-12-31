import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Link } from "react-router";
import { alertsQuery } from "../alerts/data";
import { saveQuery } from "../archive/data";
import { headlinesQuery } from "../map/layers";
import { ALERT_EVENT } from "../intro/mood";

const opened = new Date().toISOString();
const notified = new Set<string>();

/** Work that goes on whichever page is open: saving headlines, and saying when an alert goes off. */
export function Background() {
  const headlines = useQuery(headlinesQuery);
  useQuery(saveQuery(headlines.data?.items ?? []));
  const { data } = useQuery(alertsQuery);
  const [closed, setClosed] = useState<string>();
  // Only what happened since the page was opened. The number in the menu counts the rest.
  const newest = data?.hits.find(({ seen, retrievedAt }) => !seen && retrievedAt > opened);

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
          <Link to="/alerts" className="text-accent underline">See alerts</Link>
          <button type="button" onClick={() => { setClosed(newest.id); }} className="min-h-6 text-accent underline">Close</button>
        </p>
      ) : null}
    </div>
  );
}

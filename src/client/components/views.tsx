import { Link } from "react-router";
import { useOwner } from "../guests/guests";
import { ApiError } from "../lib/api";
import type { Link as Saved } from "../lib/saved";
import { useLinks } from "../watchlist/data";

const button = "flex min-h-8 items-center gap-1.5 border border-line px-2.5 text-sm hover:bg-accent-soft";

/** Every view of the subject on this page, each with the code that opens it. */
export function Views({ subject, views }: { subject: Saved; views: { code: string; label: string; to: string }[] }) {
  const { links, toggle, ready } = useLinks();
  const on = links.some(({ to }) => to === subject.to);
  const owner = useOwner();
  return (
    <div className="flex flex-wrap items-center gap-1">
      <nav aria-label={`Views of ${subject.title}`}>
        <ul className="flex flex-wrap gap-1">
          {views.filter(({ code }) => owner || code !== "AL").map(({ code, label, to }) => <li key={code}><Link to={to} className={button}><span className="font-mono text-xs text-accent">{code}</span> {label}</Link></li>)}
        </ul>
      </nav>
      <button type="button" aria-pressed={on} disabled={!ready || toggle.isPending} onClick={() => { toggle.mutate({ title: subject.title, to: subject.to }); }} className={`${button} aria-pressed:border-accent aria-pressed:text-accent`}>
        <span aria-hidden="true">{on ? "★" : "☆"}</span> {on ? "On your watchlist" : "Add to watchlist"}
      </button>
      {toggle.error ? <p role="alert" className="text-sm text-bad">{toggle.error instanceof ApiError ? toggle.error.message : "That did not work. Try again."}</p> : null}
    </div>
  );
}

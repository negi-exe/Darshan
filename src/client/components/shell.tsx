import { useQuery } from "@tanstack/react-query";
import { NavLink, Outlet, useLocation } from "react-router";
import { sessionQuery } from "../lib/queries";
import { SearchBox } from "./search-box";
import { SignOutButton } from "./sign-out-button";
import { ThemeSelect } from "./theme-select";

// Add a section here when it works, not before.
const SECTIONS = [
  { to: "/", label: "Map" },
  { to: "/search", label: "Search" },
  { to: "/system", label: "System status" },
];

export function Shell() {
  const session = useQuery(sessionQuery);
  const isMap = useLocation().pathname === "/";
  return (
    <div className="min-h-dvh md:grid md:grid-cols-[11rem_minmax(0,1fr)]">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-10 focus:bg-panel focus:px-3 focus:py-2">
        Skip to content
      </a>
      <header className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line bg-panel px-4 py-3 md:sticky md:top-0 md:h-dvh md:flex-col md:items-stretch md:border-r md:border-b-0 md:py-5">
        <p className="flex items-center gap-2 text-lg font-semibold">
          <img src="/favicon.svg" alt="" width="22" height="22" />
          Darshan
        </p>
        <nav aria-label="Main" className="md:mt-4 md:flex-1">
          <ul className="flex flex-wrap gap-1 md:-mx-2 md:flex-col">
            {SECTIONS.map(({ to, label }) => (
              <li key={to}>
                <NavLink to={to} className="block px-2 py-1.5 hover:bg-accent-soft aria-[current=page]:bg-accent-soft aria-[current=page]:font-medium aria-[current=page]:text-accent">
                  {label}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
        <div className="flex w-full flex-wrap items-center justify-between gap-2 md:flex-col md:items-start">
          <ThemeSelect />
          {session.data ? (
            <div className="flex min-w-0 max-w-full flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">
              <p>
                Signed in as <span className="wrap-anywhere text-ink">{session.data.login}</span>
              </p>
              {session.data.signInMethod === "github" ? <SignOutButton /> : null}
            </div>
          ) : null}
        </div>
      </header>
      <main id="main" tabIndex={-1} className={isMap ? "min-w-0 outline-none" : "min-w-0 px-4 py-6 outline-none md:px-8 md:py-7"}>
        {isMap ? null : <SearchBox />}
        <Outlet />
      </main>
    </div>
  );
}

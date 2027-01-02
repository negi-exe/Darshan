import { useQuery } from "@tanstack/react-query";
import { NavLink, Outlet, useLocation } from "react-router";
import { sessionQuery } from "../lib/queries";
import { alertsQuery } from "../alerts/data";
import { watchlistQuery } from "../watchlist/data";
import { useOwner } from "../guests/guests";
import { isOwnerPage } from "../lib/commands";
import { Background } from "./background";
import { Clocks } from "./clocks";
import { CommandMenu } from "./command-menu";
import { EyeLogo } from "./eye-logo";
import { PriceStrip } from "./price-strip";
import { SearchBox } from "./search-box";
import { SignOutButton } from "./sign-out-button";
import { ThemeSelect } from "./theme-select";

// Add a section here when it works, not before.
const SECTIONS: { to: string; label: string }[] = [
  { to: "/", label: "Today" },
  { to: "/map", label: "Map" },
  { to: "/monitor", label: "Monitor" },
  { to: "/markets", label: "Markets" },
  { to: "/weather", label: "Weather" },
  { to: "/buzz", label: "Buzz" },
  { to: "/watchlist", label: "Watchlist" },
  { to: "/alerts", label: "Alerts" },
  { to: "/archive", label: "Archive" },
  { to: "/search", label: "Search" },
  { to: "/graph", label: "Graph" },
  { to: "/cases", label: "Cases" },
  { to: "/system", label: "System status" },
  { to: "/help", label: "Help" },
];
/** Pages that use the whole width and set their own spacing. */
const DENSE = /^\/(?:$|map$|monitor$|markets$|buzz$|panel\/|chart\/|country\/|weather$|compare$)/;

export function Shell() {
  const session = useQuery(sessionQuery);
  const owner = useOwner();
  const guest = session.data?.signInMethod === "guest";
  const unseen = useQuery({ ...alertsQuery, enabled: owner }).data?.unseen ?? 0;
  const changes = useQuery({ ...watchlistQuery, enabled: owner }).data?.unseen ?? 0;
  const news: Record<string, number> = { "/alerts": unseen, "/watchlist": changes };
  const { pathname } = useLocation();
  const dense = DENSE.test(pathname);
  return (
    <div className={`flex min-h-dvh flex-col ${pathname === "/map" ? "lg:h-dvh" : ""}`}>
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-10 focus:bg-panel focus:px-3 focus:py-2">
        Skip to content
      </a>
      <header className="border-b border-line bg-panel">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-2 px-3 sm:gap-x-5 py-2">
          <p className="wordmark text-lg sm:text-2xl font-semibold">Darshan</p>
          <div className="order-last min-w-0 basis-full md:order-none md:max-w-2xl md:flex-1 md:basis-60"><SearchBox /></div>
          <Clocks />
          <div className="ml-auto flex flex-wrap items-center gap-x-2 sm:gap-x-3 gap-y-1 text-sm text-muted">
            <ThemeSelect />
            {session.data ? (
              <>
                <p className="hidden sm:block">
                  <span className="sr-only">Signed in as </span>{guest ? "Guest: " : ""}<span className="wrap-anywhere text-ink">{session.data.login}</span>
                </p>
                {session.data.signInMethod !== "local_development" ? <SignOutButton /> : null}
              </>
            ) : null}
            <EyeLogo />
          </div>
        </div>
        <nav aria-label="Main" className="px-1">
          <ul className="flex flex-wrap">
            {SECTIONS.filter((section) => !guest || !isOwnerPage(section.to)).map(({ to, label }) => (
              <li key={to}>
                <NavLink to={to} end={to === "/"} className="block border-b-2 border-transparent px-2.5 py-1 text-sm hover:bg-accent-soft aria-[current=page]:border-accent aria-[current=page]:font-medium aria-[current=page]:text-accent">
                  {label}{news[to] ? <span className="ml-1.5 bg-accent px-1 text-xs font-medium text-panel">{news[to]}<span className="sr-only"> new</span></span> : null}
                </NavLink>
              </li>
            ))}
            <li className="ml-auto"><CommandMenu /></li>
          </ul>
        </nav>
      </header>
      <PriceStrip />
      {owner ? <Background /> : null}
      <main id="main" tabIndex={-1} className={`min-h-0 min-w-0 flex-1 outline-none ${dense ? "" : "px-4 py-6 md:px-8"}`}>
        <Outlet />
      </main>
    </div>
  );
}

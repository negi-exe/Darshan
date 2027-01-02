import { Link } from "react-router";
import { INSTRUMENTS } from "../../shared/markets";
import { SCOPES } from "../find/places";
import { useOwner } from "../guests/guests";
import { COMMANDS, isOwnerPage, VIEWS } from "../lib/commands";

const code = "font-mono text-[0.875em]";
export function HelpPage() {
  const owner = useOwner();
  return (
    <>
      <title>Help | Darshan</title>
      <h1 className="text-2xl font-semibold">Codes and symbols</h1>
      <p className="mt-2 max-w-prose">
        Press <kbd className="border border-line px-1.5 font-mono text-xs">/</kbd> anywhere, type a code or symbol, and press Enter. Anything else, such as{" "}
        <span className={code}>example.com</span> or <span className={code}>8.8.8.8</span>, is looked up. Places, topics and questions, such as “earthquakes in Japan”, search the live data. Suggestions appear as you type: choose one with the arrow keys.
      </p>
      <p className="mt-2 max-w-prose">
        <kbd className="border border-line px-1.5 font-mono text-xs">Ctrl K</kbd>, or <kbd className="border border-line px-1.5 font-mono text-xs">⌘ K</kbd> on a Mac, opens the command menu: every page by name, and actions such as changing the theme. <kbd className="border border-line px-1.5 font-mono text-xs">Esc</kbd> closes it.
      </p>
      <div className="mt-6 grid gap-8 lg:grid-cols-2">
        <section aria-labelledby="codes">
          <h2 id="codes" className="font-semibold">Pages</h2>
          <ul className="mt-2 border-b border-line bg-panel">
            {COMMANDS.filter(({ path }) => owner || !isOwnerPage(path)).map((command) => (
              <li key={command.code} className="border-t border-line">
                <Link to={command.path} className="flex gap-4 px-3 py-1.5 hover:bg-accent-soft"><span className="w-12 font-mono text-accent">{command.code}</span>{command.label}</Link>
              </li>
            ))}
          </ul>
        </section>
        <div className="space-y-8">
          <section aria-labelledby="views">
            <h2 id="views" className="font-semibold">Views of something</h2>
            <p className="mt-1 max-w-prose text-sm text-muted">Type a country, city, company or symbol and a view, in either order.</p>
            <ul className="mt-2 border-b border-line bg-panel">
              {VIEWS.map((view) => <li key={view.code} className="flex flex-wrap gap-x-4 border-t border-line px-3 py-1.5"><span className="w-12 font-mono text-accent">{view.code}</span><span className="flex-1">{view.label}</span><span className="font-mono text-sm text-muted">{view.example}</span></li>)}
            </ul>
          </section>
          <section aria-labelledby="scopes">
            <h2 id="scopes" className="font-semibold">Search one kind of thing</h2>
            <p className="mt-1 max-w-prose text-sm text-muted">Start with one of these signs, such as “@Siemens” or “!fortinet”. “&gt;” lists the codes.</p>
            <ul className="mt-2 border-b border-line bg-panel">
              {Object.values(SCOPES).filter(({ prefix }) => prefix).map(({ prefix, name }) => <li key={name} className="flex gap-4 border-t border-line px-3 py-1.5"><span className="w-12 font-mono text-accent">{prefix}</span>{name}</li>)}
            </ul>
          </section>
        </div>
        <section aria-labelledby="symbols" className="lg:col-span-2">
          <h2 id="symbols" className="font-semibold">Symbols</h2>
          <ul className="mt-2 grid border-b border-line bg-panel sm:grid-cols-2 lg:grid-cols-4">
            {INSTRUMENTS.map(({ symbol, name }) => (
              <li key={symbol} className="border-t border-line">
                <Link to={`/chart/${symbol}`} className="flex gap-4 px-3 py-1.5 hover:bg-accent-soft"><span className="w-16 font-mono text-accent">{symbol}</span>{name}</Link>
              </li>
            ))}
          </ul>
        </section>
        <section aria-labelledby="eye" className="lg:col-span-2">
          <h2 id="eye" className="font-semibold">The eye</h2>
          <p className="mt-1 max-w-prose text-sm text-muted">It likes being stroked and dislikes being poked. Left alone, it falls asleep. Its moods are only for fun and say nothing about the news or your results.</p>
        </section>
      </div>
    </>
  );
}

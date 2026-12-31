import { Link } from "react-router";
import { INSTRUMENTS } from "../../shared/markets";
import { COMMANDS } from "../lib/commands";

const code = "font-mono text-[0.875em]";
export function HelpPage() {
  return (
    <>
      <title>Help | Darshan</title>
      <h1 className="text-2xl font-semibold">Codes and symbols</h1>
      <p className="mt-2 max-w-prose">
        Press <kbd className="border border-line px-1.5 font-mono text-xs">/</kbd> anywhere, type a code or symbol, and press Enter. Anything else, such as{" "}
        <span className={code}>example.com</span> or <span className={code}>8.8.8.8</span>, is looked up. Places, topics and questions, such as “earthquakes in Japan”, search the live data. Suggestions appear as you type: choose one with the arrow keys.
      </p>
      <div className="mt-6 grid gap-8 lg:grid-cols-2">
        <section aria-labelledby="codes">
          <h2 id="codes" className="font-semibold">Pages</h2>
          <ul className="mt-2 border-b border-line bg-panel">
            {COMMANDS.map((command) => (
              <li key={command.code} className="border-t border-line">
                <Link to={command.path} className="flex gap-4 px-3 py-1.5 hover:bg-accent-soft"><span className="w-12 font-mono text-accent">{command.code}</span>{command.label}</Link>
              </li>
            ))}
          </ul>
        </section>
        <section aria-labelledby="symbols">
          <h2 id="symbols" className="font-semibold">Symbols</h2>
          <ul className="mt-2 grid border-b border-line bg-panel sm:grid-cols-2">
            {INSTRUMENTS.map(({ symbol, name }) => (
              <li key={symbol} className="border-t border-line">
                <Link to={`/chart/${symbol}`} className="flex gap-4 px-3 py-1.5 hover:bg-accent-soft"><span className="w-16 font-mono text-accent">{symbol}</span>{name}</Link>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </>
  );
}

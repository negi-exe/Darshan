import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { findInstrument } from "../../shared/markets";
import { PriceChange } from "../components/price-change";
import { StatusLabel } from "../components/status";
import { compareLink } from "../lib/commands";
import { quotesQuery } from "../lib/queries";
import { recent, toggleWatched, watched, type Link as Saved } from "../lib/saved";
import { changeText, price } from "../monitor/data";

export function WatchlistPage() {
  const list = watched.use();
  const before = recent.use();
  const quotes = useQuery(quotesQuery);
  const symbols = list.flatMap(({ to }) => (to.startsWith("/chart/") ? findInstrument(to.slice(7)) ?? [] : []));
  return (
    <div className="max-w-4xl">
      <title>Watchlist | Darshan</title>
      <h1 className="text-2xl font-semibold">Your watchlist</h1>
      <p className="mt-1 max-w-prose text-muted">Kept in this browser only. It does not follow you to another device, and clearing the browser’s data removes it.</p>
      {quotes.error ? <p className="mt-3 text-sm"><StatusLabel tone="bad">{quotes.data ? "Prices stopped updating" : "Prices are unavailable"}</StatusLabel></p> : null}
      {list.length === 0 ? (
        <p className="mt-5 max-w-prose border border-line bg-panel px-4 py-3">Nothing here yet. Open a price chart, a country or a city’s weather and select “Add to watchlist”. Try <Link to="/chart/BTC" className="text-accent underline">BTC</Link>, <Link to="/country/JP" className="text-accent underline">Japan</Link> or <Link to="/weather" className="text-accent underline">the weather</Link>.</p>
      ) : (
        <>
          <ul className="mt-5 border-b border-line bg-panel">
            {list.map((link) => {
              const quote = link.to.startsWith("/chart/") ? quotes.data?.quotes.find(({ instrument }) => instrument.symbol === link.to.slice(7)) : undefined;
              const change = quote ? changeText(quote) : undefined;
              return (
                <Entry key={link.to} link={link} onRemove={() => { toggleWatched(link); }}>
                  {quote && change ? <span className="font-mono text-sm"><span key={quote.last} className="changed">{price(quote.last)}</span> <PriceChange direction={change.direction}>{change.text}</PriceChange></span> : null}
                </Entry>
              );
            })}
          </ul>
          {symbols.length > 1 ? <p className="mt-3"><Link to={compareLink(symbols.slice(0, 5).map(({ symbol }) => symbol))} className="text-accent underline">Compare {symbols.length > 5 ? "the first five prices" : "these prices"}</Link></p> : null}
        </>
      )}
      {before.length > 0 ? (
        <section aria-labelledby="recent" className="mt-8">
          <div className="flex items-baseline gap-4"><h2 id="recent" className="font-semibold">Recent searches</h2><button type="button" onClick={() => { recent.write([]); }} className="min-h-6 text-sm text-accent underline">Clear them</button></div>
          <ul className="mt-2 border-b border-line bg-panel">{before.map((link) => <Entry key={link.to} link={link} />)}</ul>
        </section>
      ) : null}
    </div>
  );
}

function Entry({ link, onRemove, children }: { link: Saved; onRemove?: () => void; children?: React.ReactNode }) {
  return (
    <li className="flex flex-wrap items-center gap-x-4 border-t border-line px-3 py-1">
      <Link to={link.to} className="min-w-0 flex-1 text-accent wrap-anywhere hover:underline">{link.title}</Link>
      {children}
      {onRemove ? <button type="button" onClick={onRemove} className="min-h-8 px-2 text-sm text-muted underline">Remove<span className="sr-only"> {link.title}</span></button> : null}
    </li>
  );
}

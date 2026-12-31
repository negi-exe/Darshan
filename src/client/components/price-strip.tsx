import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { quotesQuery } from "../lib/queries";
import { changeText, price } from "../monitor/data";
import { PriceChange } from "./price-change";

const SHOWN = ["SPY", "QQQ", "VGK", "IEMG", "BTC", "ETH", "PAXG", "SLV", "XLE", "EURUSD", "GBPUSD", "USDJPY", "NVDA"];

export function PriceStrip() {
  const { data, error } = useQuery(quotesQuery);
  return (
    <section aria-label="Prices" className="flex min-h-8 items-stretch overflow-x-auto border-b border-line bg-page font-mono text-xs" tabIndex={0}>
      {data ? (
        <ul className="flex">
          {SHOWN.flatMap((symbol) => {
            const quote = data.quotes.find(({ instrument }) => instrument.symbol === symbol);
            return quote ? [(
              <li key={symbol} className="flex border-r border-line">
                <Link to={`/chart/${symbol}`} title={quote.instrument.name} className="flex items-center gap-2 px-3 whitespace-nowrap hover:bg-accent-soft">
                  <span className="text-accent">{symbol}</span>
                  <span key={quote.last} className="changed">{price(quote.last)}</span>
                  <PriceChange direction={changeText(quote).direction}>{changeText(quote).text}</PriceChange>
                </Link>
              </li>
            )] : [];
          })}
        </ul>
      ) : null}
      {error ? <p className="self-center px-3 text-bad">{data ? "Prices stopped updating. Open Markets for details." : "Prices are unavailable. Open Markets for details."}</p> : null}
      {!data && !error ? <p className="self-center px-3 text-muted">Loading prices…</p> : null}
    </section>
  );
}

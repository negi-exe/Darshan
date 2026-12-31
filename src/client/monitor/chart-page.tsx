import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useParams } from "react-router";
import { findInstrument, type Instrument } from "../../shared/markets";
import { ErrorNotice } from "../components/error-notice";
import { PriceChange } from "../components/price-change";
import { StatusLabel } from "../components/status";
import { Time } from "../components/time";
import { alertLink } from "../alerts/data";
import { Views } from "../components/views";
import { findLink } from "../find/places";
import { compareLink } from "../lib/commands";
import { quotesQuery } from "../lib/queries";
import { NotFoundPage } from "../pages/not-found-page";
import { Chart } from "./chart";
import { changeText, direction, price, signed, type Candle } from "./data";
import { dailyQuery, hourlyQuery } from "./panels";

const SPANS = { "1 day": 1, "7 days": 7, "30 days": 30, "1 year": 366, "2 years": 732 } as const;
type Span = keyof typeof SPANS;
const stamp = (time: number) => `${new Date(time).toISOString().slice(5, 16).replace("T", " ")} UTC`;

export function ChartPage() {
  const { symbol = "" } = useParams();
  const instrument = findInstrument(symbol);
  return instrument ? <InstrumentChart key={instrument.symbol} instrument={instrument} /> : <div className="px-4 py-6 md:px-8"><NotFoundPage /></div>;
}

/** The last hour of each UTC day. */
function byDay(candles: Candle[]) {
  const days = new Map<string, { close: number; high: number; low: number }>();
  for (const { time, close, high, low } of candles) {
    const day = new Date(time).toISOString().slice(0, 10);
    const before = days.get(day);
    days.set(day, { close, high: Math.max(high, before?.high ?? high), low: Math.min(low, before?.low ?? low) });
  }
  return [...days].reverse();
}

function InstrumentChart({ instrument }: { instrument: Instrument }) {
  const [span, setSpan] = useState<Span>("7 days");
  const quotes = useQuery(quotesQuery);
  const long = SPANS[span] > 30;
  const hourly = useQuery({ ...hourlyQuery(instrument.pair), enabled: !long });
  const daily = useQuery({ ...dailyQuery(instrument.pair), enabled: long });
  const history = long ? daily : hourly;
  const quote = quotes.data?.quotes.find((candidate) => candidate.instrument === instrument);
  const candles = history.data?.candles ?? [];
  const end = candles.at(-1)?.time ?? 0;
  const shown = candles.filter(({ time }) => time > end - SPANS[span] * 86_400_000);
  const [first, last] = [shown[0], shown.at(-1)];
  const percent = first && last ? (last.close / first.close - 1) * 100 : 0;
  return (
    <div className="bg-panel px-4 py-4">
      <title>{`${instrument.symbol} | Darshan`}</title>
      <div className="flex flex-wrap items-baseline gap-x-5 gap-y-1">
        <h1 className="text-xl font-semibold"><span className="font-mono text-accent">{instrument.symbol}</span> {instrument.name}</h1>
        {quote ? (
          <p className="font-mono text-xl">
            <span key={quote.last} className="changed">{price(quote.last)}</span>{" "}
            <span className="text-base"><PriceChange direction={changeText(quote).direction}>{`${changeText(quote).text.toLowerCase()} today`}</PriceChange></span>
          </p>
        ) : quotes.error ? <StatusLabel tone="bad">Live price unavailable</StatusLabel> : null}
      </div>
      {instrument.token ? <p className="mt-1 max-w-prose text-sm text-muted">This is a token on Kraken that follows {instrument.symbol}. It is not the share or fund itself, and trades when exchanges are closed, so its price can differ.</p> : null}
      <div className="mt-3">
        <Views subject={{ title: `${instrument.symbol}, ${instrument.name}`, to: `/chart/${instrument.symbol}` }} views={[
          { code: "COMP", label: "Compare", to: compareLink([instrument.symbol, ...["SPY", "GLD"].filter((other) => other !== instrument.symbol)]) },
          { code: "AL", label: "Set an alert", to: alertLink({ kind: "price", subject: instrument.symbol }) },
          { code: "CN", label: "News", to: findLink(instrument.name) },
          ...(instrument.group === "stocks" ? [{ code: "DES", label: "Company register", to: findLink(`@${instrument.name}`) }] : []),
        ]} />
      </div>
      <div role="group" aria-label="Time span" className="mt-3 flex flex-wrap gap-1">
        {(Object.keys(SPANS) as Span[]).map((id) => (
          <button key={id} type="button" aria-pressed={span === id} onClick={() => { setSpan(id); }} className="min-h-8 border border-line px-2.5 text-sm hover:bg-accent-soft aria-pressed:border-accent aria-pressed:bg-accent-soft aria-pressed:text-accent">{id}</button>
        ))}
      </div>
      <div className="mt-3">
        {history.error ? <ErrorNotice title={history.data ? "The chart stopped updating" : "The chart could not be loaded"} error={history.error} onRetry={() => void history.refetch()} /> : null}
        {history.isPending ? <p role="status" className="text-muted">Loading the chart…</p> : null}
        {history.data && first && last ? (
          <>
            {long && first.time > end - (SPANS[span] - 3) * 86_400_000 ? <p className="mb-1 text-sm">Kraken has no earlier price than {new Date(first.time).toISOString().slice(0, 10)}, so this is shorter than {span}.</p> : null}
            <p className="mb-1 text-sm">Over {span}: <span className="font-mono"><PriceChange direction={direction(percent)}>{`${signed(percent)}%`}</PriceChange></span>, high <span className="font-mono">{price(Math.max(...shown.map(({ high }) => high)))}</span>, low <span className="font-mono">{price(Math.min(...shown.map(({ low }) => low)))}</span></p>
            <Chart points={shown.map(({ time, close }) => ({ label: long ? new Date(time).toISOString().slice(0, 10) : stamp(time), value: close }))} kind="line" height={300} name={`${instrument.symbol}, ${long ? "daily" : "hourly"} closing price`} format={price} />
            <table className="mt-5 w-full max-w-xl text-left font-mono text-sm">
              <caption className="pb-1 text-left font-sans font-semibold">By day, UTC{shown.length > 31 && long ? ", the newest 31" : ""}</caption>
              <thead className="text-xs text-muted"><tr>{["Day", "Last", "High", "Low"].map((name, index) => <th key={name} scope="col" className={`py-1 font-normal ${index ? "text-right" : ""}`}>{name}</th>)}</tr></thead>
              <tbody>{byDay(shown).slice(0, 31).map(([day, row]) => <tr key={day} className="border-t border-line"><td>{day}</td>{[row.close, row.high, row.low].map((number, index) => <td key={index} className="text-right">{price(number)}</td>)}</tr>)}</tbody>
            </table>
            <p className="mt-3 text-xs text-muted wrap-anywhere">
              {history.data.skipped > 0 ? `${history.data.skipped} ${long ? "days" : "hours"} could not be read. ` : ""}Kraken public market data, retrieved <Time iso={history.data.retrievedAt} />. <span className="font-mono">{history.data.sourceUrl}</span>
            </p>
          </>
        ) : null}
      </div>
    </div>
  );
}

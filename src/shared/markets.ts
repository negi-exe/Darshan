export type MarketGroup = "currencies" | "crypto" | "metals" | "funds" | "stocks";

export interface Instrument {
  /** Kraken's own name for the pair. */
  pair: string;
  /** What the analyst types. */
  symbol: string;
  name: string;
  group: MarketGroup;
  /** A token that follows a share or fund. It is not the share itself. */
  token: boolean;
}

const plain = (group: MarketGroup, rows: [pair: string, symbol: string, name: string][]) => rows.map(([pair, symbol, name]): Instrument => ({ pair, symbol, name, group, token: false }));
const tokens = (group: MarketGroup, rows: [symbol: string, name: string][]) => rows.map(([symbol, name]): Instrument => ({ pair: `${symbol}xUSD`, symbol, name, group, token: true }));

/** Everything with a price. The Worker asks for these pairs and no others. */
export const INSTRUMENTS: readonly Instrument[] = [
  ...plain("currencies", [
    ["ZEURZUSD", "EURUSD", "Euro in dollars"], ["ZGBPZUSD", "GBPUSD", "Pound in dollars"], ["AUDUSD", "AUDUSD", "Australian dollar in dollars"],
    ["ZUSDZJPY", "USDJPY", "Dollar in yen"], ["USDCHF", "USDCHF", "Dollar in francs"], ["ZUSDZCAD", "USDCAD", "Dollar in Canadian dollars"],
    ["EURJPY", "EURJPY", "Euro in yen"], ["EURCHF", "EURCHF", "Euro in francs"],
  ]),
  ...plain("crypto", [
    ["XXBTZUSD", "BTC", "Bitcoin"], ["XETHZUSD", "ETH", "Ether"], ["SOLUSD", "SOL", "Solana"], ["XXRPZUSD", "XRP", "XRP"], ["ADAUSD", "ADA", "Cardano"],
    ["USDTZUSD", "USDT", "Tether"], ["USDCUSD", "USDC", "USD Coin"],
  ]),
  ...plain("metals", [["PAXGUSD", "PAXG", "Gold, PAX token, 1 oz"], ["XAUTUSD", "XAUT", "Gold, Tether token, 1 oz"]]),
  ...tokens("metals", [["GLD", "Gold fund"], ["SLV", "Silver fund"], ["PPLT", "Platinum fund"], ["PALL", "Palladium fund"], ["COPX", "Copper miners"], ["URA", "Uranium"]]),
  ...tokens("funds", [
    ["SPY", "S&P 500"], ["QQQ", "Nasdaq 100"], ["IWM", "US small companies"], ["VT", "World"], ["IEMG", "Emerging markets"], ["VGK", "Europe"], ["FEZ", "Euro area"],
    ["XLE", "US energy"], ["SMH", "Chip makers"],
  ]),
  ...tokens("stocks", [
    ["AAPL", "Apple"], ["MSFT", "Microsoft"], ["NVDA", "Nvidia"], ["AMZN", "Amazon"], ["GOOGL", "Alphabet"], ["META", "Meta"], ["TSLA", "Tesla"], ["AVGO", "Broadcom"],
    ["TSM", "TSMC"], ["AMD", "AMD"], ["ORCL", "Oracle"], ["PLTR", "Palantir"], ["CRWD", "CrowdStrike"], ["NET", "Cloudflare"], ["JPM", "JPMorgan Chase"], ["LLY", "Eli Lilly"], ["XOM", "Exxon Mobil"], ["CVX", "Chevron"],
  ]),
];

export const findInstrument = (symbol: string) => INSTRUMENTS.find((instrument) => instrument.symbol === symbol.toUpperCase());

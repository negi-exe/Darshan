import type { Indicator } from "../../shared/indicator";
import { findInstrument, INSTRUMENTS } from "../../shared/markets";
import { findLink, type Place } from "../find/places";

/** Short codes for the command line. Each opens one page. */
export const COMMANDS = [
  { code: "TDAY", path: "/", label: "Today: what changed since you caught up" },
  { code: "MAP", path: "/map", label: "World map" },
  { code: "MON", path: "/monitor", label: "Monitor: every panel at once" },
  { code: "MKT", path: "/markets", label: "Markets: prices, rates and yields" },
  { code: "WETR", path: "/weather", label: "World weather and forecasts" },
  { code: "RAIN", path: "/map#overlay=radar", label: "Rain radar on the map" },
  { code: "TEMP", path: "/map#overlay=temperature", label: "Temperature on the map" },
  { code: "SAT", path: "/map#overlay=clouds", label: "Clouds on the map" },
  { code: "W", path: "/watchlist", label: "Your watchlist" },
  { code: "AL", path: "/alerts", label: "Your alerts" },
  { code: "ARCH", path: "/archive", label: "Headline archive" },
  { code: "CASE", path: "/cases", label: "Your cases and reports" },
  { code: "SRCS", path: "/sources", label: "Source health, limits and keys" },
  { code: "COMP", path: "/compare", label: "Compare prices" },
  { code: "MOST", path: "/panel/MOST", label: "Biggest price moves today" },
  { code: "ECST", path: "/panel/ECST", label: "Economies compared" },
  { code: "ECO", path: "/panel/ECO", label: "Economic calendar" },
  { code: "GLCO", path: "/panel/GLCO", label: "Commodities, monthly" },
  { code: "FXC", path: "/panel/FXC", label: "Currency table" },
  { code: "FX", path: "/panel/FX", label: "Currencies, live" },
  { code: "ECB", path: "/panel/ECB", label: "Dollar reference rates" },
  { code: "CRYP", path: "/panel/CRYP", label: "Crypto" },
  { code: "CMDT", path: "/panel/CMDT", label: "Metals" },
  { code: "WEI", path: "/panel/WEI", label: "World funds" },
  { code: "EQ", path: "/panel/EQ", label: "Shares" },
  { code: "GOVT", path: "/panel/GOVT", label: "US Treasury yields" },
  { code: "TOP", path: "/panel/TOP", label: "News headlines" },
  { code: "ALRT", path: "/panel/ALRT", label: "Serious events" },
  { code: "WX", path: "/panel/WX", label: "US weather warnings" },
  { code: "KEV", path: "/panel/KEV", label: "Exploited vulnerabilities" },
  { code: "NETS", path: "/panel/NETS", label: "Internet disruption" },
  { code: "SPWX", path: "/panel/SPWX", label: "Space weather" },
  { code: "LNCH", path: "/panel/LNCH", label: "Rocket launches" },
  { code: "DON", path: "/panel/DON", label: "Disease outbreaks" },
  { code: "BUZZ", path: "/buzz", label: "Buzz: what is trending online" },
  { code: "SRCH", path: "/panel/SRCH", label: "Trending searches" },
  { code: "READ", path: "/panel/READ", label: "Rising on Wikipedia" },
  { code: "TALK", path: "/panel/TALK", label: "Trending topics" },
  { code: "SHAR", path: "/panel/SHAR", label: "Most shared links" },
  { code: "MEME", path: "/panel/MEME", label: "Popular memes" },
  { code: "TUBE", path: "/panel/TUBE", label: "Short videos on YouTube (needs a key)" },
  { code: "TECH", path: "/panel/TECH", label: "Hacker News front page" },
  { code: "COINS", path: "/panel/COINS", label: "Most searched coins" },
  { code: "FIND", path: "/search", label: "What can be looked up" },
  { code: "GRPH", path: "/graph", label: "Relationship graph" },
  { code: "SYS", path: "/system", label: "System status and guest passes" },
  { code: "HELP", path: "/help", label: "Codes and symbols" },
] as const;

/** Pages that are not part of a guest pass. */
export const isOwnerPage = (path: string) => /^\/(?:alerts|archive|cases|sources|system)(?:[/#?]|$)/.test(path);

/** The page for a code or market symbol, or undefined when the text is something to look up. */
export function findCommand(text: string): string | undefined {
  const typed = text.trim().toUpperCase();
  if (typed === "?") return "/help";
  const command = COMMANDS.find(({ code }) => code === typed);
  if (command) return command.path;
  const instrument = findInstrument(typed);
  return instrument ? `/chart/${instrument.symbol}` : undefined;
}

export const countryLink = (code: string) => `/country/${code}`;
export const mapLink = ({ lat, lon, zoom }: Pick<Place, "lat" | "lon" | "zoom">) => `/map#lat=${lat.toFixed(3)}&lon=${lon.toFixed(3)}&zoom=${zoom.toFixed(2)}`;
/** After the #, for the same reason as resultsLink. */
export const graphLink = ({ value }: Indicator) => `/graph#${encodeURIComponent(value)}`;
export const compareLink = (symbols: readonly string[]) => `/compare#${symbols.join(",")}`;
export const archiveLink = (text: string) => `/archive#${new URLSearchParams({ q: text }).toString()}`;
export const weatherLink = (place: string) => `/weather#${new URLSearchParams({ q: place }).toString()}`;

/** Views that need a subject, such as "AAPL GP" or "WETR Japan". For the help page. */
export const VIEWS = [
  { code: "DES", label: "Overview of a country, company or symbol", example: "JAPAN DES" },
  { code: "GP", label: "Price chart", example: "NVDA GP" },
  { code: "COMP", label: "Compare up to five prices", example: "SPY QQQ BTC COMP" },
  { code: "WETR", label: "Weather in a country or city", example: "WETR ROTTERDAM" },
  { code: "MAP", label: "A country on the map", example: "SUDAN MAP" },
  { code: "CN", label: "News and events about something", example: "TAIWAN CN" },
] as const;
type ViewCode = (typeof VIEWS)[number]["code"];

const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
export const findCountry = (text: string, countries: readonly Place[]) => countries.find(({ code, name }) => code !== undefined && (code === text.toUpperCase() || plain(name) === plain(text)));

/** Reads "subject view" or "view subject". Null when the text is not in that form. */
export function findView(text: string, countries: readonly Place[]): { title: string; to: string } | null {
  const parts = text.trim().split(/\s+/);
  const last = parts.length - 1;
  const at = [last, 0].find((index) => VIEWS.some(({ code }) => code === parts[index]?.toUpperCase()));
  if (at === undefined || parts.length < 2) return null;
  const view = parts[at]?.toUpperCase() as ViewCode;
  const rest = parts.filter((_, index) => index !== at);
  const subject = rest.join(" ");
  const result = (name: string, to: string) => ({ title: `${VIEWS.find(({ code }) => code === view)?.label ?? view}: ${name}`, to });

  if (view === "COMP") {
    const symbols = rest.flatMap((word) => findInstrument(word)?.symbol ?? []);
    return symbols.length === rest.length && symbols.length <= 5 ? result(symbols.join(", "), compareLink(symbols)) : null;
  }
  const instrument = findInstrument(subject) ?? INSTRUMENTS.find(({ name }) => plain(name) === plain(subject));
  if (instrument && (view === "GP" || view === "DES")) return result(instrument.name, `/chart/${instrument.symbol}`);
  const country = findCountry(subject, countries);
  if (country?.code) {
    if (view === "DES") return result(country.name, countryLink(country.code));
    if (view === "MAP") return result(country.name, mapLink(country));
    if (view === "WETR") return result(country.name, `/weather#country=${country.code}`);
  }
  if (view === "WETR") return result(subject, weatherLink(subject));
  // "des" and "cn" can be ordinary words, so here they must be typed in capitals.
  if (parts[at] !== view) return null;
  if (view === "CN") return result(country?.name ?? instrument?.name ?? subject, findLink(country?.name ?? instrument?.name ?? subject));
  return view === "DES" ? result(subject, findLink(`@${subject}`)) : null;
}

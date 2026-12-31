import { findInstrument } from "../../shared/markets";

/** Short codes for the command line. Each opens one page. */
export const COMMANDS = [
  { code: "MAP", path: "/", label: "World map" },
  { code: "MON", path: "/monitor", label: "Monitor: every panel at once" },
  { code: "MKT", path: "/markets", label: "Markets: prices, rates and yields" },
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
  { code: "FIND", path: "/search", label: "What can be looked up" },
  { code: "SYS", path: "/system", label: "System status" },
  { code: "HELP", path: "/help", label: "Codes and symbols" },
] as const;

/** The page for a code or market symbol, or undefined when the text is something to look up. */
export function findCommand(text: string): string | undefined {
  const typed = text.trim().toUpperCase();
  if (typed === "?") return "/help";
  const command = COMMANDS.find(({ code }) => code === typed);
  if (command) return command.path;
  const instrument = findInstrument(typed);
  return instrument ? `/chart/${instrument.symbol}` : undefined;
}

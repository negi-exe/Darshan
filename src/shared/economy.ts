export type Unit = "money" | "percent" | "people";

/** World Bank series for one country's page. */
export const ECONOMY_MEASURES: Readonly<Record<string, { name: string; unit: Unit }>> = {
  "NY.GDP.MKTP.CD": { name: "Size of the economy (GDP)", unit: "money" },
  "NY.GDP.PCAP.CD": { name: "GDP per person", unit: "money" },
  "NY.GDP.MKTP.KD.ZG": { name: "Growth", unit: "percent" },
  "FP.CPI.TOTL.ZG": { name: "Inflation", unit: "percent" },
  "SL.UEM.TOTL.ZS": { name: "Unemployment", unit: "percent" },
  "GC.DOD.TOTL.GD.ZS": { name: "Central government debt, share of GDP", unit: "percent" },
  "BN.CAB.XOKA.GD.ZS": { name: "Current account, share of GDP", unit: "percent" },
  "MS.MIL.XPND.GD.ZS": { name: "Military spending, share of GDP", unit: "percent" },
  "SP.POP.TOTL": { name: "Population", unit: "people" },
};
/** The columns of the table that compares countries. */
export const WORLD_MEASURES: Readonly<Record<string, string>> = { "NY.GDP.MKTP.CD": "GDP", "NY.GDP.MKTP.KD.ZG": "Growth", "FP.CPI.TOTL.ZG": "Inflation", "SL.UEM.TOTL.ZS": "Unemployment" };

/** Large economies, and countries that are often in the news. */
export const ECONOMIES = "US CN DE JP IN GB FR IT BR CA RU KR AU ES MX ID TR NL SA CH PL SE IL AE IR EG NG ZA UA PK AR TH VN MY SG PH BD NO GR CO".split(" ");

export interface Commodity {
  /** The IMF's name for the series. */
  id: string;
  name: string;
  unit: string;
}
const commodity = (id: string, name: string, unit: string): Commodity => ({ id, name, unit });
export const COMMODITIES: readonly Commodity[] = [
  commodity("POILBRE", "Oil, Brent", "$ a barrel"), commodity("POILWTI", "Oil, WTI", "$ a barrel"), commodity("PNGASEU", "Natural gas, Europe", "$ a million BTU"), commodity("PNGASUS", "Natural gas, US", "$ a million BTU"), commodity("PNGASJP", "Liquefied gas, Asia", "$ a million BTU"), commodity("PCOALAU", "Coal, Australia", "$ a tonne"), commodity("PURAN", "Uranium", "$ a pound"),
  commodity("PCOPP", "Copper", "$ a tonne"), commodity("PALUM", "Aluminum", "$ a tonne"), commodity("PNICK", "Nickel", "$ a tonne"), commodity("PIORECR", "Iron ore", "$ a tonne"),
  commodity("PWHEAMT", "Wheat", "$ a tonne"), commodity("PMAIZMT", "Corn", "$ a tonne"), commodity("PRICENPQ", "Rice", "$ a tonne"), commodity("PSOYB", "Soybeans", "$ a tonne"),
  commodity("PCOFFOTM", "Coffee, arabica", "US cents a pound"), commodity("PCOCO", "Cocoa", "$ a tonne"), commodity("PSUGAISA", "Sugar", "US cents a pound"), commodity("PCOTTIND", "Cotton", "US cents a pound"),
];

/** Countries whose searches can be shown. Google Trends covers more; these are the ones offered here. */
export const TREND_COUNTRIES = {
  AR: "Argentina", AU: "Australia", BR: "Brazil", CA: "Canada", DE: "Germany", EG: "Egypt", ES: "Spain", FR: "France",
  GB: "United Kingdom", ID: "Indonesia", IL: "Israel", IN: "India", IT: "Italy", JP: "Japan", KE: "Kenya", KR: "South Korea",
  MX: "Mexico", NG: "Nigeria", NL: "Netherlands", PH: "Philippines", PL: "Poland", SA: "Saudi Arabia", SE: "Sweden",
  TR: "Türkiye", TW: "Taiwan", UA: "Ukraine", US: "United States", ZA: "South Africa",
} as const;
export type TrendCountry = keyof typeof TREND_COUNTRIES;
export const isTrendCountry = (value: string): value is TrendCountry => Object.hasOwn(TREND_COUNTRIES, value);

const DAY_MS = 86_400_000;
/** Wikipedia publishes each day's list some hours after the day ends. */
export const recentDays = (now: number, from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, index) => new Date(now - (from + index) * DAY_MS).toISOString().slice(0, 10));

import type { SearchId } from "../../shared/map";
import { FORECAST_FIELDS, type City } from "../../shared/weather";

const position = /^(-?\d{1,2}(?:\.\d{1,3})?),(-?\d{1,3}(?:\.\d{1,3})?)$/;
const DAY = 86_400_000;

function at(text: string, build: (lat: string, lon: string) => string): string | null {
  const [, lat = "", lon = ""] = position.exec(text) ?? [];
  return lat && lon && Math.abs(Number(lat)) <= 90 && Math.abs(Number(lon)) <= 180 ? build(lat, lon) : null;
}
const query = (base: string, values: Record<string, string>) => `${base}?${new URLSearchParams(values).toString()}`;

export function cityWeatherUrl(cities: readonly City[]): string {
  const { current, daily } = FORECAST_FIELDS;
  return `https://api.open-meteo.com/v1/forecast?latitude=${cities.map(({ lat }) => lat).join(",")}&longitude=${cities.map(({ lon }) => lon).join(",")}&current=${current.join(",")}&daily=${daily.slice(0, 3).join(",")}&forecast_days=1&timezone=auto`;
}

/** The address each search asks. Null when the text makes no sense for it. */
export const SEARCHES: Readonly<Record<SearchId, (text: string, now: Date) => string | null>> = {
  // https://open-meteo.com/en/docs/geocoding-api
  places: (name) => query("https://geocoding-api.open-meteo.com/v1/search", { name, count: "10", language: "en", format: "json" }),
  // https://nvd.nist.gov/developers/vulnerabilities. A date range may cover 120 days at most.
  cves: (keywordSearch, now) => query("https://services.nvd.nist.gov/rest/json/cves/2.0", { keywordSearch, resultsPerPage: "200", pubStartDate: new Date(now.getTime() - 119 * DAY).toISOString(), pubEndDate: now.toISOString() }),
  // https://www.federalregister.gov/developers/documentation/api/v1. Only fields without names of people.
  rules: (term) => {
    const values = new URLSearchParams({ "conditions[term]": term, per_page: "20", order: "newest" });
    for (const field of ["title", "document_number", "publication_date", "html_url", "type"]) values.append("fields[]", field);
    return `https://www.federalregister.gov/api/v1/documents.json?${values.toString()}`;
  },
  // https://open-meteo.com/en/docs
  forecast: (text) => at(text, (lat, lon) => `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=${FORECAST_FIELDS.current.join(",")}&hourly=${FORECAST_FIELDS.hourly.join(",")}&daily=${FORECAST_FIELDS.daily.join(",")}&forecast_days=7&timezone=auto`),
  // https://open-meteo.com/en/docs/air-quality-api
  air: (text) => at(text, (lat, lon) => `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${lat}&longitude=${lon}&current=us_aqi,european_aqi,pm2_5,pm10,ozone,nitrogen_dioxide&timezone=auto`),
};

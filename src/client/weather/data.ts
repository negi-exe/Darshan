import { queryOptions } from "@tanstack/react-query";
import { z } from "zod";
import { CITIES, sky, type City } from "../../shared/weather";
import { ApiError, apiFeed, apiSearch } from "../lib/api";
import { checkRows, parseJson, readFeed, unreadable, type FeedFile } from "../map/read";

const failure = z.object({ error: z.literal(true), reason: z.string() });
/** Open-Meteo explains a refusal in the body. The Worker hides failed answers, so this is for the ones sent as 200. */
function checked<T>(file: FeedFile, schema: z.ZodType<T>): T {
  const refused = failure.safeParse(parseJson(file.text, z.unknown()));
  if (refused.success) throw new ApiError("server", "Open-Meteo refused the request. Try again later.");
  return parseJson(file.text, schema);
}
const from = ({ sourceUrl, retrievedAt }: FeedFile) => ({ sourceUrl, retrievedAt });

const now = z.object({
  time: z.string(), temperature_2m: z.number(), apparent_temperature: z.number().nullish(), relative_humidity_2m: z.number().nullish(),
  precipitation: z.number().nullish(), weather_code: z.number(), wind_speed_10m: z.number().nullish(),
});
const cityRow = z.object({ current: now, daily: z.object({ temperature_2m_max: z.array(z.number()).min(1), temperature_2m_min: z.array(z.number()).min(1), precipitation_sum: z.array(z.number().nullable()).min(1) }) });
export interface CityWeather {
  city: City;
  current: z.infer<typeof now>;
  high: number;
  low: number;
  rain: number | null;
  raw: unknown;
}
export interface WorldWeather {
  cities: CityWeather[];
  missing: string[];
  sourceUrl: string;
  retrievedAt: string;
}
export function parseCities(file: FeedFile): WorldWeather {
  const rows = checked(file, z.array(z.unknown()));
  // The answer has no names. Its order is the order of the cities asked for, so a different length means nothing fits.
  if (rows.length !== CITIES.length) throw unreadable();
  const missing: string[] = [];
  const cities = CITIES.flatMap((city, index): CityWeather[] => {
    const row = cityRow.safeParse(rows[index]);
    if (!row.success) {
      missing.push(city.name);
      return [];
    }
    const { current, daily } = row.data;
    return [{ city, current, high: daily.temperature_2m_max[0] ?? NaN, low: daily.temperature_2m_min[0] ?? NaN, rain: daily.precipitation_sum[0] ?? null, raw: rows[index] }];
  });
  if (cities.length === 0) throw unreadable();
  return { cities, missing, ...from(file) };
}

const numbers = z.array(z.number().nullable());
const forecast = z.object({
  timezone_abbreviation: z.string(),
  current: now,
  hourly: z.object({ time: z.array(z.string()), temperature_2m: numbers, precipitation: numbers, precipitation_probability: numbers }),
  daily: z.object({ time: z.array(z.string()), temperature_2m_max: numbers, temperature_2m_min: numbers, precipitation_sum: numbers, weather_code: numbers, wind_speed_10m_max: numbers, sunrise: z.array(z.string()), sunset: z.array(z.string()) }),
});
export interface Day {
  day: string;
  high: number;
  low: number;
  rain: number | null;
  wind: number | null;
  sky: { text: string; sign: string };
  sunrise: string;
  sunset: string;
}
export function parseForecast(file: FeedFile) {
  const { current, hourly, daily, timezone_abbreviation: zone } = checked(file, forecast);
  const start = hourly.time.findIndex((time) => time >= current.time.slice(0, 13));
  const hours = hourly.time.map((time, index) => ({ time, temperature: hourly.temperature_2m[index] ?? null, rain: hourly.precipitation[index] ?? null, chance: hourly.precipitation_probability[index] ?? null })).slice(Math.max(0, start), Math.max(0, start) + 48);
  const days = daily.time.flatMap((day, index): Day[] => {
    const [high, low, code] = [daily.temperature_2m_max[index], daily.temperature_2m_min[index], daily.weather_code[index]];
    return high == null || low == null || code == null ? [] : [{ day, high, low, rain: daily.precipitation_sum[index] ?? null, wind: daily.wind_speed_10m_max[index] ?? null, sky: sky(code), sunrise: daily.sunrise[index]?.slice(11, 16) ?? "", sunset: daily.sunset[index]?.slice(11, 16) ?? "" }];
  });
  return { zone, current, hours, days, ...from(file) };
}
export type Forecast = ReturnType<typeof parseForecast>;

/** How far a day's average is below or above 18.3 °C (65 °F), the usual measure of heating and cooling needs. */
export function degreeDays(days: readonly Pick<Day, "high" | "low">[]): { heating: number; cooling: number } {
  const gaps = days.map(({ high, low }) => (high + low) / 2 - 18.3);
  return { heating: gaps.reduce((sum, gap) => sum + Math.max(0, -gap), 0), cooling: gaps.reduce((sum, gap) => sum + Math.max(0, gap), 0) };
}

const air = z.object({ current: z.object({ time: z.string(), us_aqi: z.number().nullable(), european_aqi: z.number().nullish(), pm2_5: z.number().nullish(), pm10: z.number().nullish(), ozone: z.number().nullish(), nitrogen_dioxide: z.number().nullish() }) });
export const parseAir = (file: FeedFile) => ({ ...checked(file, air).current, ...from(file) });
/** The categories of the US Environmental Protection Agency. */
export function airWords(aqi: number): string {
  const steps: [number, string][] = [[50, "good"], [100, "moderate"], [150, "unhealthy for sensitive groups"], [200, "unhealthy"], [300, "very unhealthy"]];
  return steps.find(([limit]) => aqi <= limit)?.[1] ?? "hazardous";
}

const placeRow = z.object({ id: z.number(), name: z.string(), latitude: z.number(), longitude: z.number(), country_code: z.string().optional(), country: z.string().optional(), admin1: z.string().optional(), feature_code: z.string().optional(), population: z.number().optional() });
export type FoundPlace = z.infer<typeof placeRow>;
export function parseFoundPlaces(file: FeedFile): { places: FoundPlace[]; skipped: number; sourceUrl: string; retrievedAt: string } {
  // With no match, "results" is left out.
  const { rows, skipped } = checkRows(checked(file, z.object({ results: z.array(z.unknown()).default([]) })).results, placeRow);
  return { places: rows, skipped, ...from(file) };
}

export interface Spot {
  name: string;
  lat: number;
  lon: number;
}
export const spotLink = ({ name, lat, lon }: Spot) => `/weather#${new URLSearchParams({ lat: lat.toFixed(2), lon: lon.toFixed(2), name }).toString()}`;
export const placeSpot = ({ name, admin1, country, latitude, longitude }: FoundPlace): Spot => ({ name: [name, admin1 === name ? undefined : admin1, country].filter(Boolean).join(", "), lat: latitude, lon: longitude });

const MINUTE = 60_000;
export const citiesQuery = queryOptions({ queryKey: ["city-weather"], queryFn: async ({ signal }) => parseCities(await readFeed(await apiFeed("/api/map/city-weather", signal))), staleTime: 30 * MINUTE, refetchInterval: 30 * MINUTE, retry: false });
const position = ({ lat, lon }: Spot) => `${lat.toFixed(2)},${lon.toFixed(2)}`;
export const forecastQuery = (spot: Spot) => queryOptions({ queryKey: ["forecast", position(spot)], queryFn: async ({ signal }) => parseForecast(await readFeed(await apiSearch("forecast", position(spot), signal))), staleTime: 30 * MINUTE, refetchInterval: 30 * MINUTE, retry: false });
export const airQuery = (spot: Spot) => queryOptions({ queryKey: ["air", position(spot)], queryFn: async ({ signal }) => parseAir(await readFeed(await apiSearch("air", position(spot), signal))), staleTime: 60 * MINUTE, retry: false });
export const foundPlacesQuery = (text: string) => queryOptions({ queryKey: ["found-places", text], queryFn: async ({ signal }) => parseFoundPlaces(await readFeed(await apiSearch("places", text, signal))), staleTime: Infinity, retry: false });

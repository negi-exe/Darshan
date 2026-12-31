export interface City {
  name: string;
  /** ISO code. */
  country: string;
  lat: number;
  lon: number;
}

/** What is asked of Open-Meteo. The browser checks the answer against the same names. */
export const FORECAST_FIELDS = {
  current: ["temperature_2m", "apparent_temperature", "relative_humidity_2m", "precipitation", "weather_code", "wind_speed_10m"],
  hourly: ["temperature_2m", "precipitation", "precipitation_probability"],
  daily: ["temperature_2m_max", "temperature_2m_min", "precipitation_sum", "weather_code", "wind_speed_10m_max", "sunrise", "sunset"],
} as const;

const rows: [name: string, country: string, lat: number, lon: number][] = [
  ["New York", "US", 40.71, -74.01], ["Chicago", "US", 41.88, -87.63], ["Houston", "US", 29.76, -95.37], ["Los Angeles", "US", 34.05, -118.24], ["Toronto", "CA", 43.65, -79.38], ["Mexico City", "MX", 19.43, -99.13],
  ["São Paulo", "BR", -23.55, -46.63], ["Buenos Aires", "AR", -34.61, -58.38], ["Bogotá", "CO", 4.71, -74.07],
  ["London", "GB", 51.51, -0.13], ["Paris", "FR", 48.85, 2.35], ["Berlin", "DE", 52.52, 13.41], ["Madrid", "ES", 40.42, -3.7], ["Rome", "IT", 41.9, 12.5], ["Rotterdam", "NL", 51.92, 4.48], ["Warsaw", "PL", 52.23, 21.01], ["Kyiv", "UA", 50.45, 30.52], ["Moscow", "RU", 55.76, 37.62], ["Istanbul", "TR", 41.01, 28.98],
  ["Cairo", "EG", 30.04, 31.24], ["Lagos", "NG", 6.45, 3.4], ["Nairobi", "KE", -1.29, 36.82], ["Khartoum", "SD", 15.5, 32.56], ["Addis Ababa", "ET", 9.02, 38.75], ["Johannesburg", "ZA", -26.2, 28.05],
  ["Jerusalem", "IL", 31.77, 35.21], ["Beirut", "LB", 33.89, 35.5], ["Baghdad", "IQ", 33.32, 44.37], ["Tehran", "IR", 35.69, 51.42], ["Riyadh", "SA", 24.71, 46.68], ["Dubai", "AE", 25.2, 55.27],
  ["Karachi", "PK", 24.86, 67.01], ["Delhi", "IN", 28.61, 77.21], ["Mumbai", "IN", 19.08, 72.88], ["Dhaka", "BD", 23.81, 90.41], ["Yangon", "MM", 16.84, 96.17], ["Bangkok", "TH", 13.76, 100.5], ["Singapore", "SG", 1.35, 103.82], ["Jakarta", "ID", -6.21, 106.85], ["Manila", "PH", 14.6, 120.98],
  ["Hong Kong", "HK", 22.32, 114.17], ["Shanghai", "CN", 31.23, 121.47], ["Beijing", "CN", 39.9, 116.41], ["Taipei", "TW", 25.03, 121.57], ["Seoul", "KR", 37.57, 126.98], ["Tokyo", "JP", 35.68, 139.69], ["Sydney", "AU", -33.87, 151.21], ["Auckland", "NZ", -36.85, 174.76],
];
export const CITIES: readonly City[] = rows.map(([name, country, lat, lon]) => ({ name, country, lat, lon }));

/** Weather codes of the World Meteorological Organization, as Open-Meteo documents them. */
const SKY: readonly [codes: number[], text: string, sign: string][] = [
  [[0], "Clear", "☀"], [[1], "Mostly clear", "🌤"], [[2], "Partly cloudy", "⛅"], [[3], "Overcast", "☁"], [[45, 48], "Fog", "🌫"], [[51, 53, 55], "Drizzle", "🌦"], [[56, 57], "Freezing drizzle", "🌧"],
  [[61], "Light rain", "🌧"], [[63], "Rain", "🌧"], [[65], "Heavy rain", "🌧"], [[66, 67], "Freezing rain", "🌧"], [[71], "Light snow", "🌨"], [[73], "Snow", "🌨"], [[75, 77], "Heavy snow", "🌨"],
  [[80, 81], "Showers", "🌦"], [[82], "Violent showers", "🌧"], [[85, 86], "Snow showers", "🌨"], [[95], "Thunderstorm", "⛈"], [[96, 99], "Thunderstorm with hail", "⛈"],
];
export function sky(code: number): { text: string; sign: string } {
  const found = SKY.find(([codes]) => codes.includes(code));
  return found ? { text: found[1], sign: found[2] } : { text: `Unknown (code ${code})`, sign: "" };
}

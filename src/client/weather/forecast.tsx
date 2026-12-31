import { useQuery } from "@tanstack/react-query";
import { sky } from "../../shared/weather";
import { ErrorNotice } from "../components/error-notice";
import { StatusLabel } from "../components/status";
import { Time } from "../components/time";
import { ApiError } from "../lib/api";
import { Chart } from "../monitor/chart";
import { airQuery, airWords, degreeDays, forecastQuery, type Day, type Spot } from "./data";
import { useUnits } from "./units";

export const Credit = () => <a href="https://open-meteo.com/" target="_blank" rel="noopener noreferrer" className="underline">Weather data by Open-Meteo.com</a>;
const dayName = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString("en", { weekday: "short", day: "numeric", timeZone: "UTC" });

/** The weather in one place. "brief" leaves out the hourly charts. */
export function ForecastView({ spot, brief = false }: { spot: Spot; brief?: boolean }) {
  const { data, error, refetch } = useQuery(forecastQuery(spot));
  const air = useQuery(airQuery(spot));
  const { temperature, wind } = useUnits();
  const now = data ? sky(data.current.weather_code) : undefined;
  const needs = data ? degreeDays(data.days) : undefined;
  return (
    <div className="space-y-4">
      {error ? <ErrorNotice title={data ? "The forecast stopped updating" : "The forecast is unavailable"} error={error} onRetry={() => void refetch()} /> : null}
      {!data && !error ? <p role="status" className="text-muted">Loading the forecast…</p> : null}
      {data && now ? (
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
          <p className="flex items-center gap-3"><span aria-hidden="true" className="text-4xl">{now.sign}</span><span className="font-mono text-4xl">{temperature(data.current.temperature_2m)}</span><span className="text-lg">{now.text}</span></p>
          <dl className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
            {([["Feels like", data.current.apparent_temperature == null ? null : temperature(data.current.apparent_temperature)], ["Humidity", data.current.relative_humidity_2m == null ? null : `${data.current.relative_humidity_2m}%`], ["Wind", data.current.wind_speed_10m == null ? null : wind(data.current.wind_speed_10m)], ["Local time", `${data.current.time.slice(11)} ${data.zone}`]] as const)
              .map(([label, value]) => (value ? <div key={label}><dt className="text-muted">{label}</dt><dd className="font-mono">{value}</dd></div> : null))}
          </dl>
        </div>
      ) : null}
      <p className="text-sm">
        {air.data ? air.data.us_aqi === null ? "Air quality: no figure for this place." : <>Air quality: <span className="font-mono">{air.data.us_aqi}</span> on the US index, {airWords(air.data.us_aqi)}. Modelled, not measured on the spot.</>
          : air.error ? <><StatusLabel tone="bad">Air quality is unavailable</StatusLabel> {air.error instanceof ApiError ? air.error.message : ""}</> : "Loading air quality…"}
      </p>
      {data ? (
        <>
          <Days days={data.days} />
          {brief ? null : (
            <>
              <Chart points={data.hours.flatMap(({ time, temperature: value }) => (value === null ? [] : [{ label: time.replace("T", " ").slice(5), value }]))} kind="line" height={150} name="Temperature, next 48 hours, local time" format={temperature} />
              <Chart points={data.hours.flatMap(({ time, rain }) => (rain === null ? [] : [{ label: time.replace("T", " ").slice(5), value: rain }]))} kind="bars" height={90} min={0} max={Math.max(1, ...data.hours.map(({ rain }) => rain ?? 0))} name="Rain or melted snow, mm an hour" format={(value) => `${value.toFixed(1)} mm`} />
              {needs ? <p className="max-w-prose text-sm text-muted">Over these {data.days.length} days: {needs.heating.toFixed(0)} heating and {needs.cooling.toFixed(0)} cooling degree days (°C). Calculated by Darshan from each day’s high and low against 18.3 °C. Energy traders use them to judge demand for gas and power.</p> : null}
            </>
          )}
          <details className="text-xs text-muted">
            <summary className="w-fit cursor-pointer">Source</summary>
            <p className="mt-1 wrap-anywhere">Retrieved <Time iso={data.retrievedAt} />. <span className="font-mono">{data.sourceUrl}</span></p>
            <pre tabIndex={0} aria-label="Raw value" className="mt-1 max-h-40 overflow-auto border border-line bg-panel p-2 font-mono whitespace-pre-wrap">{JSON.stringify(data.current, null, 2)}</pre>
          </details>
        </>
      ) : null}
      <p className="text-xs text-muted"><Credit />, CC BY 4.0. A forecast from computer models. For safety decisions, use your national weather service.</p>
    </div>
  );
}

/** One line for each day, with a bar from its low to its high on a shared scale. */
function Days({ days }: { days: Day[] }) {
  const { temperature, wind } = useUnits();
  const [low, high] = [Math.min(...days.map((day) => day.low)), Math.max(...days.map((day) => day.high))];
  const at = (value: number) => ((value - low) / (high - low || 1)) * 96 + 2;
  return (
    <div className="overflow-x-auto" tabIndex={0} role="group" aria-label="Forecast by day">
      <table className="w-full min-w-120 text-left text-sm">
        <caption className="sr-only">Forecast by day</caption>
        <thead className="text-xs text-muted"><tr>{["Day", "Sky", "Low", "", "High", "Rain", "Wind", "Sun"].map((name, index) => <th key={index} scope="col" className="px-1.5 py-1 font-normal">{name || <span className="sr-only">Range</span>}</th>)}</tr></thead>
        <tbody>
          {days.map((day) => (
            <tr key={day.day} className="border-t border-line whitespace-nowrap">
              <th scope="row" className="px-1.5 py-1 font-medium">{dayName(day.day)}</th>
              <td className="px-1.5"><span aria-hidden="true">{day.sky.sign}</span> {day.sky.text}</td>
              <td className="px-1.5 text-right font-mono">{temperature(day.low)}</td>
              <td className="w-1/3 px-1.5"><svg aria-hidden="true" viewBox="0 0 100 6" preserveAspectRatio="none" className="h-2 w-full"><rect width="100" height="6" fill="var(--line)" /><rect x={at(day.low)} width={Math.max(2, at(day.high) - at(day.low))} height="6" fill="var(--accent)" /></svg></td>
              <td className="px-1.5 font-mono">{temperature(day.high)}</td>
              <td className="px-1.5 font-mono">{day.rain === null ? "No figure" : `${day.rain.toFixed(1)} mm`}</td>
              <td className="px-1.5 font-mono">{day.wind === null ? "No figure" : wind(day.wind)}</td>
              <td className="px-1.5 font-mono text-muted">{day.sunrise}–{day.sunset}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

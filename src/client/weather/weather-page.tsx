import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useLocation } from "react-router";
import { sky } from "../../shared/weather";
import { ErrorNotice } from "../components/error-notice";
import { StatusLabel } from "../components/status";
import { alertLink } from "../alerts/data";
import { Views } from "../components/views";
import { countriesQuery } from "../country/data";
import { citiesQuery, foundPlacesQuery, placeSpot, spotLink, type Spot } from "./data";
import { Credit, ForecastView } from "./forecast";
import { setFahrenheit, useUnits } from "./units";

const LONDON: Spot = { name: "London", lat: 51.51, lon: -0.13 };
const ORDER = { place: "Place", hot: "Hottest", cold: "Coldest", wet: "Wettest", wind: "Windiest" } as const;
type Order = keyof typeof ORDER;

export function WeatherPage() {
  const { hash } = useLocation();
  const asked = new URLSearchParams(hash.slice(1));
  const [lat, lon] = [Number(asked.get("lat")), Number(asked.get("lon"))];
  const text = asked.get("q")?.trim().slice(0, 100) ?? "";
  const code = asked.get("country") ?? "";
  const spot = asked.has("lat") && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? { name: asked.get("name")?.slice(0, 120) ?? "This place", lat, lon } : undefined;
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] lg:grid-cols-[minmax(0,1fr)_26rem]">
      <title>Weather | Darshan</title>
      <section aria-label="Forecast" className="min-w-0 bg-panel px-4 py-4">
        {text ? <FromSearch key={text} text={text} /> : code ? <FromCountry code={code} /> : <Forecast spot={spot ?? LONDON} />}
      </section>
      <Cities />
    </div>
  );
}

function Forecast({ spot }: { spot: Spot }) {
  const { fahrenheit } = useUnits();
  const near = `lat=${spot.lat.toFixed(3)}&lon=${spot.lon.toFixed(3)}&zoom=5.00`;
  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-2">
        <h1 className="text-xl font-semibold">Weather: {spot.name}</h1>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={fahrenheit} onChange={(event) => { setFahrenheit(event.target.checked); }} className="size-4 accent-accent" />Fahrenheit and miles</label>
      </div>
      <div className="mb-4">
        <Views subject={{ title: `Weather: ${spot.name}`.slice(0, 120), to: spotLink(spot) }} views={[{ code: "AL", label: "Set an alert", to: alertLink({ kind: "weather", subject: `${spot.lat.toFixed(2)},${spot.lon.toFixed(2)}`, label: spot.name }) }, { code: "RAIN", label: "Rain radar", to: `/#${near}&overlay=radar` }, { code: "TEMP", label: "Temperature map", to: `/#${near}&overlay=temperature` }, { code: "SAT", label: "Clouds", to: `/#${near}&overlay=clouds` }]} />
      </div>
      <ForecastView key={spotLink(spot)} spot={spot} />
    </>
  );
}

function FromSearch({ text }: { text: string }) {
  const { data, error, refetch } = useQuery(foundPlacesQuery(text));
  const first = data?.places[0];
  if (error) return <ErrorNotice title="The place search is unavailable" error={error} onRetry={() => void refetch()} />;
  if (!data) return <p role="status" className="text-muted">Looking for {text}…</p>;
  if (!first) return <><h1 className="text-xl font-semibold">No place found</h1><p className="mt-1">Nothing is called “{text}”. Check the spelling, or try a larger place nearby.</p></>;
  return (
    <>
      {data.places.length > 1 ? (
        <nav aria-label="Other places with this name" className="mb-4 text-sm">
          <p className="text-muted">Not this one?</p>
          <ul className="flex flex-wrap gap-x-4">{data.places.slice(1, 7).map((place) => <li key={place.id}><Link to={spotLink(placeSpot(place))} className="text-accent underline">{placeSpot(place).name}</Link></li>)}</ul>
        </nav>
      ) : null}
      <Forecast spot={placeSpot(first)} />
    </>
  );
}

function FromCountry({ code }: { code: string }) {
  const { data, error, refetch } = useQuery(countriesQuery);
  if (error) return <ErrorNotice title="The country’s capital could not be loaded" error={error} onRetry={() => void refetch()} />;
  if (!data) return <p role="status" className="text-muted">Loading…</p>;
  const country = data.countries.get(code);
  return country?.capital ? <Forecast spot={{ ...country.capital, name: `${country.capital.name}, ${country.name}` }} /> : <p>No capital is listed for this country. Search for a city instead, such as “WETR Rotterdam”.</p>;
}

function Cities() {
  const { data, error, refetch } = useQuery(citiesQuery);
  const { temperature, wind } = useUnits();
  const [order, setOrder] = useState<Order>("place");
  const by: Record<Order, (row: NonNullable<typeof data>["cities"][number]) => number> = {
    place: () => 0, hot: ({ current }) => -current.temperature_2m, cold: ({ current }) => current.temperature_2m, wet: ({ rain }) => -(rain ?? 0), wind: ({ current }) => -(current.wind_speed_10m ?? 0),
  };
  const rows = [...(data?.cities ?? [])].sort((a, b) => by[order](a) - by[order](b));
  return (
    <section aria-labelledby="cities" className="min-w-0 border-line bg-panel max-lg:border-t lg:border-l">
      <div className="flex items-center gap-3 border-b border-line px-3 py-2">
        <h2 id="cities" className="flex-1 font-semibold">World cities now</h2>
        <label className="flex items-center gap-2 text-sm text-muted">Order
          <select value={order} onChange={(event) => { setOrder(event.target.value as Order); }} className="min-h-8 border border-line bg-panel px-1.5 text-ink">{(Object.keys(ORDER) as Order[]).map((id) => <option key={id} value={id}>{ORDER[id]}</option>)}</select>
        </label>
      </div>
      {error ? <div className="p-3"><ErrorNotice title={data ? "City weather stopped updating" : "City weather is unavailable"} error={error} onRetry={() => void refetch()} /></div> : null}
      {!data && !error ? <p role="status" className="px-3 py-2 text-muted">Loading cities…</p> : null}
      {data && data.missing.length > 0 ? <p className="px-3 py-2 text-sm"><StatusLabel tone="warn">Incomplete</StatusLabel> Missing: {data.missing.join(", ")}.</p> : null}
      {data ? (
        <div className="overflow-x-auto" tabIndex={0} role="group" aria-label="City table"><table className="w-full text-left text-[0.8125rem]/5">
          <caption className="sr-only">World cities now</caption>
          <thead className="text-xs text-muted"><tr>{["City", "Now", "Low to high", "Rain", "Wind"].map((name) => <th key={name} scope="col" className="px-2 py-1 font-normal">{name}</th>)}</tr></thead>
          <tbody>
            {rows.map(({ city, current, high, low, rain }) => {
              const { text, sign } = sky(current.weather_code);
              return (
                <tr key={city.name} className="border-t border-line hover:bg-accent-soft">
                  <th scope="row" className="px-2 py-0.5 font-normal"><Link to={spotLink({ ...city, name: city.name })} className="block min-h-6 text-accent hover:underline">{city.name}</Link></th>
                  <td className="px-2 font-mono whitespace-nowrap"><span role="img" aria-label={text} title={text}>{sign}</span> {temperature(current.temperature_2m)}</td>
                  <td className="px-2 font-mono whitespace-nowrap text-muted">{temperature(low).split(" ")[0]} to {temperature(high)}</td>
                  <td className="px-2 font-mono whitespace-nowrap">{rain === null ? "None given" : `${rain.toFixed(1)} mm`}</td>
                  <td className="px-2 font-mono whitespace-nowrap">{current.wind_speed_10m == null ? "None given" : wind(current.wind_speed_10m)}</td>
                </tr>
              );
            })}
          </tbody>
        </table></div>
      ) : null}
      <p className="border-t border-line px-3 py-2 text-xs text-muted">Highs, lows and rain are for the whole of today, local time. Checked every 30 minutes. <Credit />, CC BY 4.0.</p>
    </section>
  );
}

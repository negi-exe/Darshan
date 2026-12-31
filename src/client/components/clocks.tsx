import { useEffect, useState } from "react";

const CITIES = [["UTC", "UTC"], ["New York", "America/New_York"], ["London", "Europe/London"], ["Delhi", "Asia/Kolkata"], ["Tokyo", "Asia/Tokyo"]] as const;
const FORMATS = CITIES.map(([city, timeZone]) => ({ city, format: new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone }) }));

export function Clocks() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => { setNow(Date.now()); }, 5_000);
    return () => { clearInterval(timer); };
  }, []);
  return (
    <dl aria-label="World clocks" className="hidden gap-4 text-xs xl:flex">
      {FORMATS.map(({ city, format }) => (
        <div key={city}>
          <dt className="text-muted">{city}</dt>
          <dd className="font-mono text-sm/4">{format.format(now)}</dd>
        </div>
      ))}
    </dl>
  );
}

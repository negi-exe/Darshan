import { useSyncExternalStore } from "react";

const KEY = "darshan-fahrenheit";
const listeners = new Set<() => void>();
let fahrenheit: boolean | undefined;
function read(): boolean {
  if (fahrenheit === undefined) {
    try {
      fahrenheit = localStorage.getItem(KEY) === "yes";
    } catch {
      fahrenheit = false;
    }
  }
  return fahrenheit;
}
export function setFahrenheit(on: boolean): void {
  fahrenheit = on;
  try {
    localStorage.setItem(KEY, on ? "yes" : "no");
  } catch {
    // Storage can be blocked. The choice then lasts until the page is closed.
  }
  listeners.forEach((notify) => { notify(); });
}
const subscribe = (notify: () => void) => {
  listeners.add(notify);
  return () => { listeners.delete(notify); };
};

/** Open-Meteo answers in °C and km/h. */
export function useUnits() {
  const on = useSyncExternalStore(subscribe, read);
  const whole = (value: number) => String(Math.round(value)).replace("-0", "0").replace("-", "−");
  return {
    fahrenheit: on,
    temperature: (celsius: number) => (on ? `${whole(celsius * 1.8 + 32)} °F` : `${whole(celsius)} °C`),
    wind: (kmh: number) => (on ? `${Math.round(kmh * 0.621371)} mph` : `${Math.round(kmh)} km/h`),
  };
}

import type { Polygon } from "geojson";

const RAD = Math.PI / 180;

/** Where the sun is straight overhead. Good to about half a degree, from the usual short formula. */
export function sunAt(time: number): { lat: number; lon: number } {
  const days = time / 86_400_000 - 10_957.5; // Since noon on 1 January 2000.
  const mean = (357.529 + 0.98560028 * days) * RAD;
  const along = (280.459 + 0.98564736 * days + 1.915 * Math.sin(mean) + 0.02 * Math.sin(2 * mean)) * RAD;
  const tilt = 23.439 * RAD;
  const right = Math.atan2(Math.cos(tilt) * Math.sin(along), Math.cos(along)) / RAD;
  const star = (18.697374558 + 24.06570982441908 * days) * 15;
  const lon = (((right - star + 180) % 360) + 360) % 360 - 180;
  return { lat: Math.asin(Math.sin(tilt) * Math.sin(along)) / RAD, lon };
}

/** The half of the world where the sun is below the horizon. */
export function nightArea(time: number): Polygon {
  const sun = sunAt(time);
  // Right at the equinox the edge would be straight up and down.
  const slope = Math.tan((Math.abs(sun.lat) < 0.1 ? 0.1 : sun.lat) * RAD);
  const edge = Array.from({ length: 181 }, (_, step): [number, number] => {
    const lon = step * 2 - 180;
    return [lon, Math.atan(-Math.cos((lon - sun.lon) * RAD) / slope) / RAD];
  });
  const pole = slope > 0 ? -90 : 90;
  return { type: "Polygon", coordinates: [[[-180, pole], ...edge, [180, pole], [-180, pole]]] };
}

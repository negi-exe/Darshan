const PRODUCTION_CSP = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "font-src 'self'",
  // Public road cameras, shown straight from the agencies that run them. The color scale of the temperature map.
  "img-src 'self' data: https://weathercam.digitraffic.fi https://s3-eu-west-1.amazonaws.com/jamcams.tfl.gov.uk/ https://images.data.gov.sg https://maps.dwd.de",
  // Map tiles, fonts and icons. Satellite pictures from NASA. Rain radar, temperature and clouds. Wikipedia's war maps, which it limits less for a browser than for a server.
  "connect-src 'self' https://tiles.openfreemap.org https://gibs.earthdata.nasa.gov https://en.wikipedia.org https://tilecache.rainviewer.com https://maps.dwd.de",
  "worker-src 'self'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

// Vite's dev server injects inline scripts and styles and opens a WebSocket.
const DEVELOPMENT_CSP = PRODUCTION_CSP.replace("script-src 'self'", "script-src 'self' 'unsafe-inline'")
  .replace("style-src 'self'", "style-src 'self' 'unsafe-inline'")
  .replace("connect-src 'self'", "connect-src 'self' ws:");

const HEADERS: Readonly<Record<string, string>> = {
  "Content-Security-Policy": import.meta.env.DEV ? DEVELOPMENT_CSP : PRODUCTION_CSP,
  "Strict-Transport-Security": "max-age=31536000",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  // Source links must not reveal where the analyst came from.
  "Referrer-Policy": "no-referrer",
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Resource-Policy": "same-origin",
  "Permissions-Policy": "camera=(), geolocation=(), microphone=(), payment=(), usb=()",
  "X-Robots-Tag": "noindex, nofollow",
};

/** Copies the response, because responses from ASSETS have read-only headers. */
export function withSecurityHeaders(response: Response): Response {
  const secured = new Response(response.body, response);
  for (const [name, value] of Object.entries(HEADERS)) secured.headers.set(name, value);
  if (!secured.headers.has("Cache-Control")) secured.headers.set("Cache-Control", "no-store");
  return secured;
}

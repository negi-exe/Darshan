const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * True when the request may proceed.
 * Anything that can change data must prove it came from this site. A missing
 * Origin is refused: browsers always send it on these methods.
 *
 * `path` must be the router's decoded path. The raw URL can spell /api as
 * /%61pi, which still reaches the API routes.
 */
export function isSameOriginRequest(request: Request, path: string): boolean {
  const fetchSite = request.headers.get("sec-fetch-site");

  if (SAFE_METHODS.has(request.method)) {
    // API reads spend source quotas, so other sites may not trigger them either.
    return !path.startsWith("/api/") || !fetchSite || fetchSite === "same-origin" || fetchSite === "none";
  }
  if (fetchSite && fetchSite !== "same-origin") return false;
  return request.headers.get("origin") === new URL(request.url).origin;
}

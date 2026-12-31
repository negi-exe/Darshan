import { detectIndicator, type Detection, type Indicator } from "../../shared/indicator";

/**
 * The search goes after the #, which browsers never send to a server. Results can
 * be bookmarked and the Back button works, without the search reaching any log.
 */
export function resultsLink(indicator: Indicator): string {
  return `/results#${encodeURIComponent(indicator.value)}`;
}

export function readResultsHash(hash: string): Detection {
  try {
    return detectIndicator(decodeURIComponent(hash.replace(/^#/, "")));
  } catch {
    return { ok: false, message: "This link is damaged. Search again." };
  }
}

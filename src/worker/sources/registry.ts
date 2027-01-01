import { certspotter } from "./certspotter";
import { crtsh } from "./crtsh";
import { dns } from "./dns";
import { epss } from "./epss";
import { gleif } from "./gleif";
import { greynoise } from "./greynoise";
import { internetdb } from "./internetdb";
import { nvd } from "./nvd";
import { rdap } from "./rdap";
import { ripestat } from "./ripestat";
import { threatfox } from "./threatfox";
import { urlhaus } from "./urlhaus";
import { urlscan } from "./urlscan";
import { wayback } from "./wayback";
import type { SourceAdapter } from "./types";

/** Every source. Removing a line here turns that source off and affects nothing else. */
export const SOURCES: readonly SourceAdapter[] = [rdap, dns, urlhaus, threatfox, ripestat, internetdb, greynoise, urlscan, crtsh, certspotter, wayback, nvd, epss, gleif];

export function findSource(id: string): SourceAdapter | undefined {
  return SOURCES.find((source) => source.id === id);
}

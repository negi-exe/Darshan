import { dns } from "./dns";
import { epss } from "./epss";
import { gleif } from "./gleif";
import { nvd } from "./nvd";
import { rdap } from "./rdap";
import type { SourceAdapter } from "./types";

/** Every source. Removing a line here turns that source off and affects nothing else. */
export const SOURCES: readonly SourceAdapter[] = [rdap, dns, nvd, epss, gleif];

export function findSource(id: string): SourceAdapter | undefined {
  return SOURCES.find((source) => source.id === id);
}

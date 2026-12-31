import type { Indicator, IndicatorType } from "../../shared/indicator";
import type { SourceAnswer, SourceFailure } from "../../shared/lookup";
import type { Env } from "../env";
import type { SourceClient } from "./http";

export interface SourceAdapter {
  id: string;
  name: string;
  /** One line for the results page. */
  description: string;
  accepts: readonly IndicatorType[];
  /** The only hostnames this source may contact. */
  hosts: ReadonlySet<string>;
  /** Name of the secret, never its value. */
  requiresKey?: keyof Env;
  cacheTtlSeconds: number;
  /** Smallest gap between requests to this source, across all Worker instances. */
  minIntervalMs: number;
  /** For tiny quotas: runs only when the analyst asks. */
  manualOnly?: boolean;
  /** The id of a source with the same data. The page asks this one only when that one fails. */
  fallbackFor?: string;
  /** For sources that are known to be slow. The default is 8 seconds. */
  timeoutMs?: number;
  termsUrl: string;
  /** Whether a source address shows something when opened in a browser. */
  linksOpen: boolean;
  lookup(input: Indicator, ctx: AdapterContext): Promise<SourceResult>;
}

export interface AdapterContext {
  client: SourceClient;
  now: () => Date;
}

export type SourceResult = SourceAnswer | SourceFailure;

/** Thrown by the client. An adapter may catch it to report part of an answer. */
export class SourceError extends Error {
  override readonly name = "SourceError";
  constructor(readonly failure: SourceFailure) {
    super(failure.status);
  }
}

export const unavailable = (message: string) => new SourceError({ status: "unavailable", message });

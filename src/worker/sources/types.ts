import type { Indicator, IndicatorType } from "../../shared/indicator";
import type { IndicatorForm, SourceAnswer, SourceFailure } from "../../shared/lookup";
import type { SourceClient } from "./http";

/** Secrets that belong to lookup sources. */
type KeyName = "ABUSE_CH_AUTH_KEY" | "URLSCAN_API_KEY";

export interface SourceAdapter {
  id: string;
  name: string;
  /** One line for the results page. */
  description: string;
  accepts: readonly IndicatorType[];
  /** The kinds of address and hash it knows, when that is not all of them. */
  forms?: readonly IndicatorForm[];
  /** The only hostnames this source may contact. */
  hosts: ReadonlySet<string>;
  /** Name of the secret, never its value. */
  requiresKey?: KeyName;
  /** A secret that only raises its limits. It works without. */
  usesKey?: KeyName;
  /** Where the owner gets the key. */
  keyUrl?: string;
  /** For sources whose terms allow use by one person. Guests do not see them. */
  ownerOnly?: boolean;
  /** Its published limit, for the source health page. */
  limit: string;
  /** The same as numbers, when it counts whole days. */
  quota?: { most: number; days: 1 | 7 };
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
  /** The value of its secret. It may go only into a request header. */
  key?: string | undefined;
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

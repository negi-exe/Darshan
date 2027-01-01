export interface Env {
  ASSETS: Fetcher;
  DB: D1Database;
  /** Workers AI. Answers only on the deployed site. Missing in tests. */
  AI?: Pick<Ai, "run">;
  // Secrets are optional here because a deployment can be missing them.
  // Whatever reads them must fail closed when they are absent.
  /** Optional. With it, Mistral answers AI questions before Workers AI is asked. */
  MISTRAL_API_KEY?: string;
  /** Optional. Turns on URLhaus and ThreatFox. */
  ABUSE_CH_AUTH_KEY?: string;
  /** Optional. urlscan.io works without it, under limits shared with others. */
  URLSCAN_API_KEY?: string;
  /** Optional. Turns on the short YouTube videos on the Buzz page. */
  YOUTUBE_API_KEY?: string;
  GITHUB_CLIENT_ID?: string;
  GITHUB_CLIENT_SECRET?: string;
  GITHUB_OWNER_ID?: string;
  DEV_USER_ID?: string;
}

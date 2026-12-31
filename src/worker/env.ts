export interface Env {
  ASSETS: Fetcher;
  DB: D1Database;
  /** Workers AI. Answers only on the deployed site. Missing in tests. */
  AI?: Pick<Ai, "run">;
  // Secrets are optional here because a deployment can be missing them.
  // Whatever reads them must fail closed when they are absent.
  GITHUB_CLIENT_ID?: string;
  GITHUB_CLIENT_SECRET?: string;
  GITHUB_OWNER_ID?: string;
  DEV_USER_ID?: string;
}

export interface Env {
  ASSETS: Fetcher;
  DB: D1Database;
  // Secrets are optional here because a deployment can be missing them.
  // Whatever reads them must fail closed when they are absent.
  OWNER_EMAIL?: string;
  ACCESS_TEAM_DOMAIN?: string;
  ACCESS_AUD?: string;
  DEV_USER_EMAIL?: string;
}

import type { Env } from "../env";
import type { Identity } from "./access";

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * Local development only. The one caller is behind `import.meta.env.DEV`, so
 * this file is dropped from production builds; scripts/check-bundle.mjs fails
 * the build if it is not.
 */
export function devIdentity(request: Request, env: Env): Identity | null {
  const email = env.DEV_USER_EMAIL?.trim().toLowerCase();
  if (!email || !LOCAL_HOSTS.has(new URL(request.url).hostname)) return null;
  return { email, signInMethod: "local_development" };
}

import { app } from "./app";
import type { Env } from "./env";
import { withSecurityHeaders } from "./security/headers";

export default {
  // Headers are added outside the router so error responses get them too.
  async fetch(request, env, ctx) {
    return withSecurityHeaders(await app.fetch(request, env, ctx));
  },
} satisfies ExportedHandler<Env>;

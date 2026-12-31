import { app } from "./app";
import type { Env } from "./env";
import { cleanUp } from "./jobs/clean-up";
import { withSecurityHeaders } from "./security/headers";

export default {
  // Headers are added outside the router so error responses get them too.
  async fetch(request, env, ctx) {
    return withSecurityHeaders(await app.fetch(request, env, ctx));
  },
  // The one daily trigger. Later phases add their small jobs here.
  async scheduled(_controller, env) {
    const deleted = await cleanUp(env.DB, new Date());
    console.log(JSON.stringify({ event: "clean_up", deleted }));
  },
} satisfies ExportedHandler<Env>;

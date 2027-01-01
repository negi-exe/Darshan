import { app } from "./app";
import type { Env } from "./env";
import { checkAlerts } from "./jobs/check-alerts";
import { checkWatchlist } from "./jobs/check-watchlist";
import { cleanUp } from "./jobs/clean-up";
import { withSecurityHeaders } from "./security/headers";

/** The same texts as in wrangler.jsonc. Every other trigger checks the alerts. */
const DAILY = "17 8 * * *";
const WATCHLIST = "1-59/5 * * * *";

export default {
  // Headers are added outside the router so error responses get them too.
  async fetch(request, env, ctx) {
    return withSecurityHeaders(await app.fetch(request, env, ctx));
  },
  async scheduled(controller, env) {
    const now = new Date(controller.scheduledTime);
    if (controller.cron === DAILY) {
      const deleted = await cleanUp(env.DB, now);
      console.log(JSON.stringify({ event: "clean_up", deleted }));
    } else if (controller.cron === WATCHLIST) {
      // Apart from the alerts, because each run has its own 10 ms of CPU time.
      const checked = await checkWatchlist(env.DB, now);
      if (checked) console.log(JSON.stringify({ event: "check_watchlist", ...checked }));
    } else {
      const checked = await checkAlerts(env.DB, now);
      console.log(JSON.stringify({ event: "check_alerts", ...checked }));
    }
  },
} satisfies ExportedHandler<Env>;

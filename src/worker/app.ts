import { Hono, type Context } from "hono";
import { matchedRoutes } from "hono/route";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import type { ApiErrorBody } from "../shared/api";
import type { AuthResult, Identity } from "./auth/config";
import { devIdentity } from "./auth/dev-bypass";
import { guestMay } from "./auth/guest";
import { publicSignInRoutes, refusePage } from "./auth/routes";
import { endSession, verifySession } from "./auth/session";
import type { Env } from "./env";
import { alertRoutes } from "./routes/alerts";
import { briefingRoutes } from "./routes/briefing";
import { caseRoutes } from "./routes/cases";
import { guestRoutes } from "./routes/guests";
import { healthRoutes } from "./routes/health";
import { headlineRoutes } from "./routes/headlines";
import { lookupRoutes } from "./routes/lookup";
import { mapRoutes } from "./routes/map";
import { systemRoutes } from "./routes/system";
import { todayRoutes } from "./routes/today";
import { watchlistRoutes } from "./routes/watchlist";
import { isSameOriginRequest } from "./security/same-origin";

export interface AppEnv {
  Bindings: Env;
  Variables: { identity: Identity; requestId: string };
}

export const app = new Hono<AppEnv>();

// One log line per request. It names the route, never the URL, so search terms stay out of the logs.
app.use(async (c, next) => {
  const requestId = crypto.randomUUID();
  const started = Date.now();
  c.set("requestId", requestId);
  await next();
  c.header("X-Request-Id", requestId);
  if (isApi(c)) {
    console.log(
      JSON.stringify({
        event: "request",
        requestId,
        method: c.req.method,
        route: matchedRoutes(c).find((route) => !route.path.includes("*"))?.path ?? "unmatched",
        status: c.res.status,
        ms: Date.now() - started,
      }),
    );
  }
});

// The way in: /auth/start, /auth/callback, /auth/guest and one stylesheet. Nothing else may go above the check below.
app.route("/auth", publicSignInRoutes);

// Runs before everything else, including static files. Add no route above this line.
app.use(async (c, next) => {
  const auth = await authenticate(c);
  if (!auth.ok) {
    // Browsers opening a page get a sign-in link. Scripts, files and API calls get a plain refusal.
    if (!isApi(c) && c.req.header("accept")?.includes("text/html")) return refusePage(c, auth);
    console.warn(JSON.stringify({ event: "refused", requestId: c.var.requestId, status: auth.status, reason: auth.logReason }));
    return refuse(c, auth.status, auth.code, auth.message);
  }
  c.set("identity", auth.identity);
  await next();
});

app.use(async (c, next) => {
  if (!isSameOriginRequest(c.req.raw, c.req.path)) {
    return refuse(c, 403, "cross_origin", "This request did not come from Darshan, so it was refused.");
  }
  await next();
});

// Guests get a short list of routes. Anything not on it is the owner's, including what is added later.
app.use(async (c, next) => {
  if (c.var.identity.signInMethod === "guest" && !guestMay(c)) return refuse(c, 403, "owner_only", "This is not part of a guest pass.");
  await next();
});

app.route("/api", systemRoutes);
app.route("/api", guestRoutes);
app.route("/api", lookupRoutes);
app.route("/api", mapRoutes);
app.route("/api", briefingRoutes);
app.route("/api", alertRoutes);
app.route("/api", headlineRoutes);
app.route("/api", caseRoutes);
app.route("/api", healthRoutes);
app.route("/api", watchlistRoutes);
app.route("/api", todayRoutes);
app.post("/api/sign-out", async (c) => {
  await endSession(c);
  return c.body(null, 204);
});
app.all("/api/*", (c) => refuse(c, 404, "not_found", "There is no such API route."));
app.all("/api", (c) => refuse(c, 404, "not_found", "There is no such API route."));

app.on(["GET", "HEAD"], "*", async (c) => {
  const response = await c.env.ASSETS.fetch(c.req.raw);
  if (!new URL(c.req.url).pathname.startsWith("/assets/")) {
    return withCacheControl(response, "private, no-cache");
  }
  // Unknown paths fall back to index.html. A missing build file must be a 404,
  // or a browser would cache HTML in place of a script.
  if (response.headers.get("content-type")?.startsWith("text/html")) return c.text("Not found", 404);
  return withCacheControl(response, response.ok ? "private, max-age=31536000, immutable" : "no-store");
});

app.all("*", (c) => {
  c.header("Allow", "GET, HEAD");
  return refuse(c, 405, "method_not_allowed", "This address only supports reading.");
});

app.onError((error, c) => {
  // The message may quote source content or a query, so only its type is logged.
  console.error(JSON.stringify({ event: "unhandled_error", requestId: c.var.requestId, error: error.name }));
  return refuse(c, 500, "internal_error", "Something failed on the server. The request id is in the logs.");
});

async function authenticate(c: Context<AppEnv>): Promise<AuthResult> {
  if (import.meta.env.DEV) {
    const identity = devIdentity(c.req.raw, c.env);
    if (identity) return { ok: true, identity };
  }
  return verifySession(c);
}

function isApi(c: Context<AppEnv>): boolean {
  return c.req.path === "/api" || c.req.path.startsWith("/api/");
}

function refuse(c: Context<AppEnv>, status: ContentfulStatusCode, code: string, message: string): Response {
  if (!isApi(c)) return c.text(message, status);
  return c.json({ error: { code, message, requestId: c.var.requestId } } satisfies ApiErrorBody, status);
}

function withCacheControl(response: Response, value: string): Response {
  const copy = new Response(response.body, response);
  copy.headers.set("Cache-Control", value);
  return copy;
}

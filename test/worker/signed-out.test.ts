import { expect, it } from "vitest";
import { app } from "../../src/worker/app";
import { assetFetch, call, ORIGIN } from "./helpers";

/** The only ways in without a session. The sign-in page is the answer to everything else. */
const OPEN = ["GET /auth/start", "GET /auth/callback", "POST /auth/guest", "GET /auth/sign-in.css"];

it("refuses every route there is to a visitor without a session", async () => {
  const routes = [...new Set(app.routes.filter(({ method, path }) => method !== "ALL" && !path.includes("*")).map(({ method, path }) => `${method} ${path}`))];
  expect(routes.filter((route) => route.includes(" /auth/")).sort()).toEqual([...OPEN].sort());
  const closed = routes.filter((route) => !OPEN.includes(route));
  expect(closed.length).toBeGreaterThan(30);
  for (const route of closed) {
    const [method = "", path = ""] = route.split(" ");
    const response = await call(path.replace(/:\w+/g, "1"), method === "GET" ? {} : { method, headers: { origin: ORIGIN, "content-type": "application/json" }, body: "{}" });
    expect(response.status, route).toBe(401);
  }
  expect(assetFetch).not.toHaveBeenCalled();
});

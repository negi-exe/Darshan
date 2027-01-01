// Serves the production build from dist/ in the real Workers runtime, with the same
// sign-in code that is deployed. The only stand-in is GitHub, which answers for two
// made-up users and checks PKCE the way GitHub does.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { gzipSync } from "node:zlib";
import { convertV4MiniflareOptions, Miniflare, Response } from "miniflare";
import { unstable_getMiniflareWorkerOptions, unstable_splitSqlQuery } from "wrangler";
import feeds from "../test/fixtures/map.json" with { type: "json" };
import buzz from "../test/fixtures/buzz.json" with { type: "json" };
import terminal from "../test/fixtures/terminal.json" with { type: "json" };
import keyed from "../test/worker/fixtures/keyed.json" with { type: "json" };
import monitor from "../test/fixtures/monitor.json" with { type: "json" };
import { CLIENT_ID, CLIENT_SECRET, OTHER_SESSION, OWNER_ID, OWNER_LOGIN, OWNER_SESSION, PORT } from "./settings.mjs";

const root = path.join(import.meta.dirname, "..");
// Recent, so the time range does not hide them.
for (const { properties } of feeds.quakes.features) properties.time = Date.now() - 60_000;
const headlines = gzipSync(feeds.headlines.map((row) => JSON.stringify({ ...row, date: new Date().toISOString() })).join("\n"));
/** @type {Record<string, { id: number, login: string }>} */
const users = { owner: { id: OWNER_ID, login: OWNER_LOGIN }, other: { id: 2002, login: "someone-else" } };

let mailServer = 0;
/** Answers for one made-up name, in the shape from each source's documentation. @param {import("miniflare").Request} request */
function sources(request) {
  const url = new URL(request.url);
  if (url.hostname === "earthquake.usgs.gov") return Response.json(feeds.quakes);
  if (url.hostname === "ucdp.uu.se") return new Response(feeds.conflicts);
  if (url.hostname === "firms.modaps.eosdis.nasa.gov") return new Response("latitude,longitude,acq_date,acq_time,satellite,confidence,frp,daynight\n");
  if (url.hostname === "api.unhcr.org") return Response.json({ items: [] });
  if (url.hostname === "api.first.org") return Response.json({ data: [{ cve: url.searchParams.get("cve"), epss: "0.909000000", percentile: "0.998090000", date: "2026-12-30" }] });
  if (url.hostname === "api.greynoise.io") return Response.json(keyed.greynoise);
  if (url.hostname === "urlscan.io") return Response.json(keyed.urlscan);
  if (url.hostname === "api.adsb.lol") return new Response("slow down", { status: 429, headers: { "retry-after": "600" } });
  if (url.hostname === "tie.digitraffic.fi") return Response.json(feeds.camerasFi);
  if (url.hostname === "api.tfl.gov.uk") return Response.json(feeds.camerasLondon);
  if (url.pathname.includes("/gdeltv3/gal/")) return new Response(headlines);
  if (url.hostname === "storage.googleapis.com") return new Response("missing", { status: 404 });
  if (url.hostname === "api.worldbank.org") return Response.json(url.pathname.includes(";") && url.pathname.includes("US") ? terminal.economies : url.pathname.includes("indicator") ? terminal.economy : terminal.countries);
  if (url.hostname === "api.imf.org") return Response.json(terminal.commodities);
  if (url.hostname === "www.federalreserve.gov") return Response.json(terminal.calendarFed);
  if (url.hostname === "apps.bea.gov") return Response.json({ "Gross Domestic Product": { release_dates: [new Date(Date.now() + 86_400_000).toISOString()] } });
  // Down on purpose: the calendar must say what is missing.
  if (url.hostname === "ec.europa.eu") return new Response("down", { status: 500 });
  if (url.hostname === "api.rainviewer.com") return Response.json(terminal.radar);
  if (url.hostname === "geocoding-api.open-meteo.com") return Response.json(terminal.places);
  if (url.hostname === "air-quality-api.open-meteo.com") return Response.json(terminal.air);
  if (url.hostname === "api.open-meteo.com") return Response.json(url.searchParams.has("hourly") ? terminal.forecast : (url.searchParams.get("latitude") ?? "").split(",").map((_, index) => ({ current: { ...terminal.forecast.current, temperature_2m: index }, daily: terminal.forecast.daily })));
  if (url.hostname === "trends.google.com") return new Response(buzz.searches);
  if (url.hostname === "wikimedia.org") {
    // The newest list is a day late, so the page must take the one before.
    const day = (/** @type {number} */ days) => new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10).split("-");
    const [asked, two] = [url.pathname.split("/").slice(-3), day(2)];
    if (asked.join() === day(1).join()) return new Response("not yet", { status: 404 });
    const list = asked.join() === two.join() ? buzz.wikiNewest : buzz.wikiBefore;
    return Response.json({ items: [{ ...list.items[0], year: asked[0], month: asked[1], day: asked[2] }] });
  }
  if (url.hostname === "public.api.bsky.app") return Response.json(buzz.bluesky);
  if (url.hostname === "mastodon.social") return Response.json(url.pathname.endsWith("tags") ? buzz.tags : buzz.links);
  if (url.hostname === "hn.algolia.com") return Response.json(buzz.stories);
  if (url.hostname === "api.imgflip.com") return Response.json(buzz.memes);
  // Down on purpose: the page must say which list is missing.
  if (url.hostname === "api.coingecko.com") return new Response("down", { status: 500 });
  if (url.hostname === "www.federalregister.gov") return Response.json(terminal.rules);
  if (url.hostname === "services.nvd.nist.gov") return Response.json(url.searchParams.has("keywordSearch") ? terminal.cves : { vulnerabilities: [] });
  if (url.hostname === "api.gleif.org") return Response.json({ data: [{ id: "W38RGI023J3WT1HWRP32", attributes: { entity: { legalName: { name: "Siemens Aktiengesellschaft" }, headquartersAddress: { city: "München", country: "DE" }, category: "GENERAL", status: "ACTIVE" }, registration: { status: "ISSUED" } } }], meta: { pagination: { total: 1 } } });
  if (url.hostname === "api.kraken.com" && url.searchParams.get("interval") === "1440") {
    const day = Math.floor(Date.now() / 86_400_000) * 86_400;
    return Response.json({ error: [], result: { [url.searchParams.get("pair") ?? ""]: Array.from({ length: 60 }, (_, index) => { const close = String(100 + index + 5 * Math.sin(index)); return [day - (59 - index) * 86_400, close, close, close, close, close, "1", 5]; }), last: day } });
  }
  if (url.hostname === "api.kraken.com") return Response.json(url.pathname.endsWith("OHLC") ? monitor.candles : url.searchParams.has("asset_class") ? monitor.stockQuotes : monitor.quotes);
  if (url.hostname === "api.weather.gov") return Response.json(monitor.weather);
  if (url.hostname === "volcano.si.edu") return new Response(monitor.volcanoes);
  if (url.hostname === "api.ioda.inetintel.cc.gatech.edu") return Response.json(monitor.internet);
  if (url.hostname === "ll.thespacedevs.com") return Response.json(monitor.launches);
  if (url.hostname === "api.frankfurter.dev") return Response.json(monitor.rates);
  if (url.hostname === "home.treasury.gov") return new Response(monitor.yields);
  if (url.hostname === "www.cisa.gov") return Response.json(monitor.exploited);
  // Down on purpose: a panel must say so.
  if (url.hostname === "www.who.int") return new Response("down", { status: 500 });
  if (url.hostname === "services.swpc.noaa.gov") return Response.json(url.pathname.includes("scales") ? monitor.scales : monitor.kp);
  if (url.origin === "https://cloudflare-dns.com") {
    const name = url.searchParams.get("name");
    const type = url.searchParams.get("type");
    // A different mail server each time, so that the second check finds a change.
    if (name?.startsWith("changing.") && type === "MX") return Response.json({ Status: 0, Answer: [{ name, type: 15, TTL: 300, data: `10 mail${++mailServer}.e2e-target.com.` }] });
    const known = name === "found.e2e-target.com" && type === "A";
    return Response.json(known ? { Status: 0, Answer: [{ name, type: 1, TTL: 300, data: "198.51.100.7" }] } : { Status: 0 });
  }
  if (url.href === "https://rdap.verisign.com/com/v1/domain/e2e-target.com") {
    return Response.json({
      objectClassName: "domain",
      ldhName: "E2E-TARGET.COM",
      entities: [
        { roles: ["registrar"], publicIds: [{ type: "IANA Registrar ID", identifier: "292" }], vcardArray: ["vcard", [["fn", {}, "text", "Example Registrar"]]] },
        { roles: ["registrant"], vcardArray: ["vcard", [["fn", {}, "text", "PRIVATE"], ["email", {}, "text", "PRIVATE"]]] },
      ],
    });
  }
  return new Response("blocked", { status: 599 });
}

/** A code is "<user>.<code challenge>". @param {import("miniflare").Request} request */
async function github(request) {
  const { origin, pathname } = new URL(request.url);
  const address = `${request.method} ${origin}${pathname}`;
  if (address === "POST https://github.com/login/oauth/access_token") {
    const form = new URLSearchParams(await request.text());
    if (form.get("client_id") !== CLIENT_ID || form.get("client_secret") !== CLIENT_SECRET) return Response.json({ error: "incorrect_client_credentials" });
    const [user, challenge] = (form.get("code") ?? "").split(".");
    const actual = createHash("sha256").update(form.get("code_verifier") ?? "").digest("base64url");
    if (challenge !== actual) return Response.json({ error: "bad_verification_code" });
    return Response.json({ access_token: `token-${user}`, scope: "", token_type: "bearer" });
  }
  if (address === "GET https://api.github.com/user") {
    const user = users[request.headers.get("authorization")?.replace("Bearer token-", "") ?? ""];
    return user ? Response.json(user) : new Response("{}", { status: 401 });
  }
  if (address === `DELETE https://api.github.com/applications/${CLIENT_ID}/token`) return new Response(null, { status: 204 });
  return sources(request);
}

const configPath = path.join(root, "dist/darshan/wrangler.json");
const { workerOptions } = unstable_getMiniflareWorkerOptions(configPath);
const mf = new Miniflare(convertV4MiniflareOptions({
  ...workerOptions,
  port: PORT,
  host: "localhost",
  rootPath: path.dirname(configPath),
  modules: [{ type: "ESModule", path: path.join(root, "dist/darshan/index.js") }],
  bindings: {
    GITHUB_CLIENT_ID: CLIENT_ID,
    GITHUB_CLIENT_SECRET: CLIENT_SECRET,
    GITHUB_OWNER_ID: String(OWNER_ID),
    // Must have no effect: the code that reads this is not in the production build.
    DEV_USER_ID: String(OWNER_ID),
  },
  outboundService: github,
}));

const db = await mf.getD1Database("DB");
await db.exec("CREATE TABLE d1_migrations (id INTEGER PRIMARY KEY, name TEXT UNIQUE, applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP)");
for (const name of readdirSync(path.join(root, "migrations")).filter((file) => file.endsWith(".sql")).sort()) {
  const sql = readFileSync(path.join(root, "migrations", name), "utf8");
  await db.batch(unstable_splitSqlQuery(sql).map((statement) => db.prepare(statement)));
  await db.prepare("INSERT INTO d1_migrations (name) VALUES (?)").bind(name).run();
}

const now = Date.now();
for (const [session, user] of /** @type {const} */ ([[OWNER_SESSION, "owner"], [OTHER_SESSION, "other"]])) {
  await db
    .prepare("INSERT INTO sessions (token_hash, user_id, login, created_at, expires_at) VALUES (?, ?, ?, ?, ?)")
    .bind(createHash("sha256").update(session).digest("hex"), users[user]?.id, users[user]?.login, new Date(now).toISOString(), new Date(now + 3_600_000).toISOString())
    .run();
}
// Every test is the same user at the same time, so the limit per minute would fail them at random.
// The limit itself is tested in test/worker.
setInterval(() => void db.exec("DELETE FROM user_rate_limits"), 2_000);
await mf.ready;
console.log(`Production build on http://localhost:${PORT}`);

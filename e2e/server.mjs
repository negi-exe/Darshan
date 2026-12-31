// Serves the production build from dist/ in the real Workers runtime, with the same
// sign-in code that is deployed. The only stand-in is Cloudflare's signing-key address,
// which answers with a throwaway key made at start-up.
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { convertV4MiniflareOptions, Miniflare, Response } from "miniflare";
import { unstable_getMiniflareWorkerOptions, unstable_splitSqlQuery } from "wrangler";
import { AUDIENCE, OWNER, PORT, TEAM, TOKEN_FILE } from "./settings.mjs";

const root = path.join(import.meta.dirname, "..");
const { privateKey, publicKey } = await generateKeyPair("RS256");
const jwk = { ...(await exportJWK(publicKey)), kid: "e2e", alg: "RS256", use: "sig" };

/** @param {Record<string, string>} claims */
const sign = (claims) =>
  new SignJWT({ type: "app", ...claims })
    .setProtectedHeader({ alg: "RS256", kid: "e2e" })
    .setIssuer(TEAM)
    .setAudience([AUDIENCE])
    .setIssuedAt()
    .setExpirationTime("1h")
    .sign(privateKey);

const configPath = path.join(root, "dist/darshan/wrangler.json");
const { workerOptions } = unstable_getMiniflareWorkerOptions(configPath);
const mf = new Miniflare(convertV4MiniflareOptions({
  ...workerOptions,
  port: PORT,
  host: "localhost",
  rootPath: path.dirname(configPath),
  modules: [{ type: "ESModule", path: path.join(root, "dist/darshan/index.js") }],
  bindings: {
    OWNER_EMAIL: OWNER,
    ACCESS_TEAM_DOMAIN: TEAM,
    ACCESS_AUD: AUDIENCE,
    // Must have no effect: the code that reads this is not in the production build.
    DEV_USER_EMAIL: OWNER,
  },
  /** @param {{ url: string }} request */
  outboundService: (request) =>
    request.url === `${TEAM}/cdn-cgi/access/certs` ? Response.json({ keys: [jwk] }) : new Response("blocked", { status: 599 }),
}));

const db = await mf.getD1Database("DB");
await db.exec("CREATE TABLE d1_migrations (id INTEGER PRIMARY KEY, name TEXT UNIQUE, applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP)");
for (const name of readdirSync(path.join(root, "migrations")).filter((file) => file.endsWith(".sql")).sort()) {
  const sql = readFileSync(path.join(root, "migrations", name), "utf8");
  await db.batch(unstable_splitSqlQuery(sql).map((statement) => db.prepare(statement)));
  await db.prepare("INSERT INTO d1_migrations (name) VALUES (?)").bind(name).run();
}

rmSync(path.dirname(TOKEN_FILE), { recursive: true, force: true });
mkdirSync(path.dirname(TOKEN_FILE), { recursive: true });
writeFileSync(TOKEN_FILE, JSON.stringify({ owner: await sign({ email: OWNER }), other: await sign({ email: "other@example.com" }) }));
await mf.ready;
console.log(`Production build on http://localhost:${PORT}`);

# Decisions

Newest last. Dates are when the linked documentation was checked.

## 1. Access needs payment details: open (2026-12-30)

The project rule is "no payment card". Cloudflare's [Zero Trust setup page](https://developers.cloudflare.com/cloudflare-one/setup/) requires payment details to finish sign-up even on the Free plan, and says the Free plan is not charged. The rule and the choice of Access conflict.

Access is built as specified. Sign-in lives in `src/worker/auth/`, and the rest of the app only sees an `Identity`, so it can be replaced. The owner has to choose between giving payment details and moving sign-in into the Worker.

## 2. Check the Access token, not `ctx.access`

Cloudflare now offers `ctx.access` for reading the signed-in user. Its [documentation](https://developers.cloudflare.com/workers/configuration/cloudflare-access/) says a Worker with static assets does not receive it. Darshan has static assets, so the Worker verifies the `Cf-Access-Jwt-Assertion` header itself: signature, RS256 only, issuer, audience, expiry and token type.

## 3. The Worker also checks the owner's email

A loose Access policy, such as "any Cloudflare account", would let strangers in. The Worker refuses every email except `OWNER_EMAIL`. All three settings are required; if one is missing or malformed, every request gets 503.

## 4. Every request goes through the Worker

`run_worker_first` is `true`, so static files are checked too. The cost is that they count toward the 100,000 free requests a day. Hashed files are cached in the browser for a year, so a page view after the first is a handful of requests.

## 5. The local sign-in bypass is removed at build time

The bypass is behind `import.meta.env.DEV`, which the production build replaces with `false`. The build refuses to run with a non-production `NODE_ENV`, and `scripts/check-bundle.mjs` fails if the bypass is still in the output. When it does exist, it works only on localhost with `DEV_USER_EMAIL` set.

## 6. Settings are secrets, not variables

`OWNER_EMAIL`, `ACCESS_TEAM_DOMAIN` and `ACCESS_AUD` are not all sensitive, but storing them with `wrangler secret put` keeps a personal email out of the repository and stops a deploy from overwriting them.

## 7. Cached results have two dates

The specification asks for expired cache rows to be deleted daily, and also to be served with their age when a source fails. `fresh_until` says when to ask the source again. `delete_after` says when the clean-up may delete the row.

## 8. The database enforces the evidence rules

Triggers and checks stop edits to a saved finding, blank or invalid ratings, a 26th watchlist item, and failures cached as results. These hold even if application code has a bug. Child tables of `cases` carry no owner, so every query on them must join to `cases` and filter on `owner_email`.

`0004_case_integrity` closes two gaps found in review: `INSERT OR REPLACE` could rewrite a saved finding, and a note could point at a finding in another case. It is a new migration rather than an edit to `0001`, because local databases may already have applied `0001`.

## 9. Cloudflare's own request logs are off

Cloudflare's [invocation logs](https://developers.cloudflare.com/workers/observability/logs/workers-logs/) record the full URL, which would include search terms. They are disabled, and the Worker writes one line per API request with the route, status and duration.

## 10. Versions held back

- `@cloudflare/vite-plugin` 1.x. Version 2 reads `cloudflare.config.ts` instead of `wrangler.jsonc`, while the documented test setup uses `wrangler.jsonc`. Staying on 1.x keeps one configuration file.
- TypeScript 6.0. `typescript-eslint` supports versions below 6.1.
- `ws` is overridden to 8.23.4 because Cloudflare's development tools pin a version with known denial-of-service problems. It is not in the deployed Worker.

## 11. Only finished sections appear in the navigation

Search, cases and the rest get a navigation entry when they work. TanStack Table, Cytoscape and MapLibre will be installed in the phase that uses them.

## 12. Tables for KEV and OFAC wait

Their columns depend on the source formats, and the rule is to read each source's documentation before coding it.

## 13. Security checks use the router's path (2026-12-31)

Hono decodes the address before matching, so `/%61pi/session` reaches `/api/session`. A check that reads the raw URL would miss it. Any check that depends on the path uses `c.req.path`.

# Decisions

Newest last. Dates are when the linked documentation was checked.

## 1. GitHub sign-in instead of Cloudflare Access (2026-12-31)

The specification asked for Cloudflare Access and for no payment card. Cloudflare's [Zero Trust setup page](https://developers.cloudflare.com/cloudflare-one/setup/) requires payment details even on the Free plan, so the two conflicted. The owner chose GitHub sign-in inside the Worker, which needs no card.

The cost is more security code here, and strangers' requests count toward the 100,000 a day, because nothing stops them before the Worker.

## 2. How sign-in works (2026-12-31)

- **State and PKCE** are kept in a 10-minute `__Host-` cookie, not in D1. Otherwise strangers could use up the daily write allowance by starting sign-ins.
- **GitHub's token** has no scope, is used once to read the user id, is then revoked, and is never stored.
- **Sessions** are 256 random bits in a `__Host-`, `HttpOnly`, `Secure`, `SameSite=Lax` cookie. D1 holds only the SHA-256, so a copy of the database cannot be used to sign in. Signing out deletes the row, so a copied cookie stops working.
- **Length** is a fixed 7 days. Extending it on use would cost a database write for ordinary reading.
- **`Lax`, not `Strict`**, because `Strict` would withhold the cookie on the redirect back from GitHub. Changes are protected by the same-origin check.
- **No sign-in library.** The flow is three requests, and a library would add more code than it saves.

## 3. The owner is a numeric GitHub user id (2026-12-31)

GitHub's documentation says never to identify people by username or email, because both can change. The specification says to record the user's email on cases. Without an extra scope GitHub may not give one, so `0005_github_sign_in` replaces `owner_email` with `owner_id`. The affected tables had never been written to; the migration undoes itself if they contain rows.

All three settings are required, even to check an existing session. If one is missing or malformed, every request gets 503. The owner's id is compared on every request, so changing `GITHUB_OWNER_ID` ends the old owner's sessions.

## 4. Every request goes through the Worker

`run_worker_first` is `true`, so static files are checked too. The cost is that they count toward the 100,000 free requests a day. Hashed files are cached in the browser for a year, so a page view after the first is a handful of requests.

## 5. The local sign-in bypass is removed at build time

The bypass is behind `import.meta.env.DEV`, which the production build replaces with `false`. The build refuses to run with a non-production `NODE_ENV`, and `scripts/check-bundle.mjs` fails if the bypass is still in the output. When it does exist, it works only on localhost with `DEV_USER_ID` set.

## 6. Settings are secrets, not variables

`GITHUB_CLIENT_ID` and `GITHUB_OWNER_ID` are not sensitive like `GITHUB_CLIENT_SECRET`, but storing all three with `wrangler secret put` keeps the owner's identity out of the repository and stops a deploy from overwriting them.

## 7. Cached results have two dates

The specification asks for expired cache rows to be deleted daily, and also to be served with their age when a source fails. `fresh_until` says when to ask the source again. `delete_after` says when the clean-up may delete the row.

## 8. The database enforces the evidence rules

Triggers and checks stop edits to a saved finding, blank or invalid ratings, a 26th watchlist item, and failures cached as results. These hold even if application code has a bug. Child tables of `cases` carry no owner, so every query on them must join to `cases` and filter on `owner_id`.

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

## 14. The RDAP registry list is part of the code (2026-12-31)

The specification asks for the server to be found from IANA's files, and also for a fixed list of allowed hostnames. Reading IANA's files at run time would let a downloaded file decide what Darshan contacts. `scripts/update-rdap-servers.mjs` writes them to `servers.json` instead, so every new hostname shows up in a review. The cost is that the list ages until someone runs `npm run rdap:servers`.

Registries know `example.com`, not `www.example.com`. The first version tried the shortest name and added labels, but the live test showed that Nominet has a record for `co.uk` itself, which would have been shown for every `.co.uk` name. The Public Suffix List (`tldts`) answers this properly in one request. Known gap: it does not recognise public endings below the top level that are themselves internationalized, such as `公司.cn`. The panel always names what was looked up.

## 15. RDAP keeps a short list of fields and drops everything else

Removing known personal fields would miss new ones, so only named fields are read. The raw value shown is therefore the cleaned record, not the registry's full answer.

- A domain's registrant is never kept, even when marked as an organization, because the marking is not reliable.
- An address range or AS number keeps the holder's name only when the registry marks it as an organization.
- Network names are kept as technical labels. A registry could in theory put a person's name in one.
- DNS records are shown as published. An SOA record includes the zone's contact mailbox.

Captured answers in `test/worker/fixtures/` have every contact value replaced with `PRIVATE`, and the tests fail if that word comes out.

## 16. A search never appears in an address

Lookups send the indicator in the request body. The results page keeps it after the `#`, which browsers do not send to servers, so bookmarks and the Back button still work. The page title does not include it.

## 17. How lookups fail

- A source's failure is a normal answer (HTTP 200) with its own status. HTTP errors are for bad requests and Darshan's own limit.
- An answer with parts missing says so and is not cached. "Empty" needs every part to have been answered.
- After a 429, the wait is stored in D1 per hostname (`source_limits`), so one busy registry does not block the others. `0006` moves this out of `source_health`, which has one row per source.
- Expired answers are kept for 7 more days, for when a source is down.
- Each user gets 120 lookups a minute.
- If D1 is down, lookups still run without the cache, except for sources that need a minimum gap.

## 18. Organization is the fallback type

Text that fits no other kind and contains a letter is treated as an organization name. Something that looks like a broken indicator (`1.2.3`, `example..com`) gets an explanation instead.

# Sources

## Data sources

None are built yet. Each gets an entry here, with terms, limits, documentation link and date checked, after its current official documentation has been read and before its adapter is written. The limits in the project instructions have not been checked yet.

## Platform

| Service | What was checked | Documentation | Checked |
|---|---|---|---|
| Workers Free | 10 ms CPU, 100,000 requests a day, 50 external subrequests, 5 cron triggers, 6 simultaneous connections | [Limits](https://developers.cloudflare.com/workers/platform/limits/) | 2026-12-30 |
| Static assets | Requests that run the Worker first count toward the daily limit, and get a 429 once it is used up | [Billing and limitations](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/) | 2026-12-30 |
| D1 Free | 5 million rows read and 100,000 written a day, 500 MB per database. Stops with errors at the limit and does not bill | [Pricing](https://developers.cloudflare.com/d1/platform/pricing/), [Limits](https://developers.cloudflare.com/d1/platform/limits/) | 2026-12-30 |

## GitHub sign-in

Read on 2026-12-31 from the source of docs.github.com ([github/docs](https://github.com/github/docs), last changed 2026-12-23).

| What | Finding | Documentation |
|---|---|---|
| Flow | `state` and PKCE (`S256` only) are strongly recommended. Codes last 10 minutes. Failures arrive as an `error` field in the body | [Authorizing OAuth apps](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps) |
| Scope | With no scope, a token can read public information only, which includes `GET /user` | [Scopes](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/scopes-for-oauth-apps), [Users API](https://docs.github.com/en/rest/users/users) |
| Identity | Use the numeric `id`. Never use a username or email, which can change | [Best practices](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/best-practices-for-creating-an-oauth-app) |
| Callback URL | Must match exactly when wildcard matching is off | [Authorizing OAuth apps](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps#redirect-urls) |
| Token expiry | Apps registered from 2027-01-05 only get expiring tokens. No effect here: the token is used once and revoked | [Creating an OAuth app](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/creating-an-oauth-app) |
| Revoking | `DELETE /applications/{client_id}/token`, answers 204 | [OAuth applications API](https://docs.github.com/en/rest/apps/oauth-applications) |
| REST API | A `User-Agent` is required. Version sent: `2026-03-10` | [Getting started](https://docs.github.com/en/rest/using-the-rest-api/getting-started-with-the-rest-api) |

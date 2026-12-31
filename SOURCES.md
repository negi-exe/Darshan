# Sources

## Data sources

Sources not listed here are not built, and their limits in the specification have not been checked.

### DNS (Cloudflare 1.1.1.1)

Checked 2026-12-31, from the source of Cloudflare's documentation. Tested live the same day. No key.

| What | Finding | Documentation |
|---|---|---|
| Address | `https://cloudflare-dns.com/dns-query?name=&type=` with `Accept: application/dns-json`. One record type per request, so a lookup is 7 requests | [DNS JSON](https://developers.cloudflare.com/1.1.1.1/encryption/dns-over-https/make-api-requests/dns-json/) |
| Stability | The JSON format has no standard behind it and may change | Same page |
| Limits | No number is published. Typical use is not limited; scanning or proxying may be | [Troubleshooting](https://developers.cloudflare.com/1.1.1.1/troubleshooting/) |
| Terms | Cloudflare's website terms | [Terms of use](https://developers.cloudflare.com/1.1.1.1/terms-of-use/) |

Its addresses return an error in a browser, so Darshan shows them as text, not links.

### RDAP (domain and IP registries)

Checked 2026-12-31. No key. Tested live the same day: Verisign (`.com`), PIR (`.org`), Nominet (`.uk`), ARIN and RIPE NCC. The other registries in the list are untested.

| What | Finding | Documentation |
|---|---|---|
| Finding the server | IANA's bootstrap files, longest match, https preferred. 1,203 domain endings and 384 hostnames. **Not covered:** many country endings, including `.io`, `.de`, `.ru`, `.cn`, and `.edu` | [RFC 9224](https://www.rfc-editor.org/rfc/rfc9224.html), [files](https://data.iana.org/rdap/) |
| Answers | 404 means no record. Members of `events` and `publicIds` may be missing (erratum 7340) | [RFC 9083](https://www.rfc-editor.org/rfc/rfc9083.html) |
| Rate limits | 429, sometimes with `Retry-After`. No registry tested publishes a number for all queries | [RFC 7480](https://www.rfc-editor.org/rfc/rfc7480.html) |

| Registry | Terms that matter here | Read from |
|---|---|---|
| [Verisign](https://www.verisign.com/legal-center/rdap-terms/) | No high-volume automated queries. May restrict access at its discretion | Search summary only |
| PIR | No high-volume automated queries. Queries are throttled per IP address | The notice in its answers |
| [Nominet](https://nominet.uk/rdap-tos) | No high-volume automated queries. **Forbids copying or reusing any part of the database without permission** | The notice in its answers |
| [ARIN](https://www.arin.net/resources/registry/whois/tou/) | Using the service means accepting its terms. Not read: the site was not reachable | Read this before phase 5 |
| [RIPE NCC](https://docs.db.ripe.net/RIPE-Database-Acceptable-Use-Policy) | 1,000 personal data sets per IP address per 24 hours, then blocked. Its answers contain contacts, which count even though Darshan discards them | Search summary only |

Darshan sends one request per lookup, only when the analyst searches, and keeps the answer for 24 hours.

The [Public Suffix List](https://publicsuffix.org/) decides which part of a name was registered. It comes with the `tldts` package (MIT), so Dependabot keeps it current. `npm run rdap:servers` refreshes the registry list; review the change and commit it.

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

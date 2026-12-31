# Handoff

State on 2026-12-31, at the end of phase 2. Phase 1b is deployed at https://darshan.darshandarshan.workers.dev. Phase 2 is not deployed yet; it adds migration `0006` and a daily cron job.

## Start here

1. Clone the repository, open a terminal in its folder and run `claude`. It reads `CLAUDE.md` by itself.
2. Paste the phase 3 prompt from `docs/PHASES.md`, then one phase prompt at a time.

Running Claude Code on your own computer suits this project best: it can sign in to Cloudflare through your browser and reach the data sources. In a Claude Code cloud session, network access is limited by default, so live tests of the sources need their hostnames allowed first.

Before `npm run dev`, copy `.dev.vars.example` to `.dev.vars` and set `DEV_USER_ID` yourself. Claude Code's project settings stop it from opening that file.

## What exists

- **Worker:** GitHub sign-in with state and PKCE; a session check on every page, file and API route; refuses everything when a setting is missing; admits only `GITHUB_OWNER_ID`. Security headers, same-origin rule for writes, `/api/session`, `/api/system`, `/api/sign-out`.
- **Database:** `0001_cases`, `0002_lookups`, `0003_watchlist`, `0004_case_integrity`, `0005_github_sign_in`, `0006_source_limits`. The case and watchlist tables are tested but unused.
- **Lookups:** indicator detection, `/api/sources`, `/api/lookup/:source`, the adapter framework, and the DNS and RDAP adapters. A daily clean-up at 08:17 UTC.
- **Client:** shell, search box, results page with one panel per source, sign-out, themes, System status page, not-found page, and error handling that covers an ended session.
- **Tooling:** 330 Vitest tests, 62 Playwright runs, a bundle check, a CI workflow, Dependabot, gitleaks.

## Checked on the live site

Reported by the owner on 2026-12-31:

- GitHub sign-in works end to end, and so does signing out and back in. System status shows "Protected" and "Up to date".
- A private window gets only a sign-in message, on the site and on `/api/system`.
- The live log showed no `token_not_revoked`, so GitHub accepted the revocation.
- CPU time is about 2 ms per request. The limit is 10 ms. Phase 2 adds parsing, so check again.

## Tested against the real sources

On 2026-12-31 the production build, running in the local Workers runtime, asked Cloudflare DNS and five registries (Verisign, PIR, Nominet, ARIN, RIPE NCC) for real domains, addresses and an AS number. Names that do not exist came back as empty, and `.io` as unavailable. The cache, usage counts and cron job worked in the same run.

## What has not been tested

- **Phase 2 on Cloudflare.** Check that CPU time stays under 10 ms, and whether registries refuse Cloudflare's shared addresses.
- **The other registries**, including APNIC, LACNIC and AFRINIC.
- **Real rate limiting, timeouts and server errors.** Covered by tests only.
- **The registries' terms** were not all read in full. See `SOURCES.md`. Nominet forbids copying its data without permission, which matters for saved findings and reports in phase 5.

## What does not exist yet

Sources for hashes, CVEs and organizations, pivoting, graph, cases, ratings, watchlist, news, map, reports, the source health page (the counts are being recorded), other keyboard shortcuts, and tables for KEV and OFAC.

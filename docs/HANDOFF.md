# Handoff

State on 2026-12-31, at the end of phase 1b. Darshan is deployed at https://darshan.darshandarshan.workers.dev.

## Start here

1. Clone the repository, open a terminal in its folder and run `claude`. It reads `CLAUDE.md` by itself.
2. Paste the phase 2 prompt from `docs/PHASES.md`, then one phase prompt at a time.

Running Claude Code on your own computer suits this project best: it can sign in to Cloudflare through your browser and reach the data sources. In a Claude Code cloud session, network access is limited by default, so live tests of the sources need their hostnames allowed first.

Before `npm run dev`, copy `.dev.vars.example` to `.dev.vars` and set `DEV_USER_ID` yourself. Claude Code's project settings stop it from opening that file.

## What exists

- **Worker:** GitHub sign-in with state and PKCE; a session check on every page, file and API route; refuses everything when a setting is missing; admits only `GITHUB_OWNER_ID`. Security headers, same-origin rule for writes, `/api/session`, `/api/system`, `/api/sign-out`.
- **Database:** `0001_cases`, `0002_lookups`, `0003_watchlist`, `0004_case_integrity`, `0005_github_sign_in`. The app uses `sessions` and the migration status today. The other tables are tested but unused.
- **Client:** shell, sign-out, themes, System status page, not-found page, and error handling that covers an ended session.
- **Tooling:** 142 Vitest tests, 46 Playwright runs, a bundle check, a CI workflow, Dependabot, gitleaks.

## Checked on the live site

Reported by the owner on 2026-12-31:

- GitHub sign-in works end to end, and so does signing out and back in. System status shows "Protected" and "Up to date".
- A private window gets only a sign-in message, on the site and on `/api/system`.
- The live log showed no `token_not_revoked`, so GitHub accepted the revocation.
- CPU time is about 2 ms per request. The limit is 10 ms. Phase 2 adds parsing, so check again.

## What has not been tested

- **CI on GitHub.** The workflow has never run there. Its commands pass locally.
- **All data sources.** No documentation has been read and no limit in the specification has been confirmed.

## What does not exist yet

Search, sources, results, pivoting, graph, cases, ratings, watchlist, news, map, reports, source health, keyboard shortcuts, rate limiting, the outbound allowlist, the daily cron job, and tables for KEV and OFAC.

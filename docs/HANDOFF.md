# Handoff

State on 2026-12-31, at the end of phase 1.

## Start here

1. Clone the repository, open a terminal in its folder and run `claude`. It reads `CLAUDE.md` by itself.
2. Settle the open decision below, then paste the matching phase 1b prompt from `docs/PHASES.md`.
3. After that, paste one phase prompt at a time.

Running Claude Code on your own computer suits this project best: it can sign in to Cloudflare through your browser and reach the data sources. In a Claude Code cloud session, network access is limited by default, so live tests of the sources need their hostnames allowed first.

Before `npm run dev`, copy `.dev.vars.example` to `.dev.vars` and set `DEV_USER_EMAIL` yourself. Claude Code's project settings stop it from opening that file.

## Open decision: sign-in

The project rule is "no payment card". Cloudflare's [Zero Trust setup page](https://developers.cloudflare.com/cloudflare-one/setup/) requires payment details to finish sign-up even on the Free plan, and says the Free plan is not charged. Access is part of Zero Trust.

| Option | For | Against |
|---|---|---|
| A. Keep Access | Already built. Stops strangers before they reach the Worker | Payment details must be on file |
| B. GitHub sign-in inside the Worker | No card | More security code to maintain. Strangers' requests count toward the 100,000 a day |

Do not deploy without one of them.

## What exists

- **Worker:** token check on every page, file and API route; refuses everything when a setting is missing; admits only `OWNER_EMAIL`. Security headers, same-origin rule for writes, `/api/session`, `/api/system`.
- **Database:** `0001_cases`, `0002_lookups`, `0003_watchlist`, `0004_case_integrity`. Only the migration status is read by the app today. The other tables are tested but unused.
- **Client:** shell, themes, System status page, not-found page, and error handling that covers an ended session.
- **Tooling:** 111 Vitest tests, 34 Playwright runs, a bundle check, a CI workflow, Dependabot, gitleaks.

## What has not been tested

- **Never deployed.** The real Access login and CPU time on the Free plan are unknown.
- **The token header on a live Worker.** Cloudflare's documentation says the token arrives in `Cf-Access-Jwt-Assertion`. The browser tests send that header themselves, signed with a stand-in key.
- **CI on GitHub.** The workflow has never run there. Its commands pass locally.
- **All data sources.** No documentation has been read and no limit in the specification has been confirmed.

## What does not exist yet

Search, sources, results, pivoting, graph, cases, ratings, watchlist, news, map, reports, source health, keyboard shortcuts, rate limiting, the outbound allowlist, the daily cron job, and tables for KEV and OFAC.

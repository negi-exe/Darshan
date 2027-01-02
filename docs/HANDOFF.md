# Handoff

State on 2027-01-02, after phase 10, the last in `docs/PHASES.md`, and the Today page. Phase 6 (SEC EDGAR, OFAC) was skipped by the owner. The site is at https://darshan.darshandarshan.workers.dev; which version it runs is not known here. `npm run deploy` applies new migrations and timers.

## Start here

1. Clone the repository, open a terminal in its folder and run `claude`. It reads `CLAUDE.md` by itself.
2. Read `docs/AUDIT.md`: what was checked at the end, and where the app differs from the specification.

Running Claude Code on your own computer suits this project best: it can sign in to Cloudflare through your browser and reach the data sources. In a Claude Code cloud session, network access is limited by default, so live tests of the sources need their hostnames allowed first.

Before `npm run dev`, copy `.dev.vars.example` to `.dev.vars` and set `DEV_USER_ID` yourself. Claude Code's project settings stop it from opening that file.

## What exists

- **Worker:** GitHub sign-in with state and PKCE; a session check on every page, file and API route; refuses everything when a setting is missing; admits only `GITHUB_OWNER_ID`. Security headers, same-origin rule for writes, `/api/session`, `/api/system`, `/api/sign-out`.
- **Database:** `0001_cases`, `0002_lookups`, `0003_watchlist`, `0004_case_integrity`, `0005_github_sign_in`, `0006_source_limits`, `0007_alerts_and_headlines`, `0008_guest_passes`, `0009_case_values`, `0010_watchlist_checks`, `0011_today_looks`.
- **Lookups:** indicator detection, `/api/sources`, `/api/lookup/:source`, the adapter framework, and the DNS, RDAP, EPSS, NVD, GLEIF, crt.sh, Cert Spotter, RIPEstat, Shodan InternetDB, Wayback Machine, URLhaus, ThreatFox, urlscan.io and GreyNoise adapters. Results have links to other indicators (`lib/pivots.ts`), a trail, copy buttons and a detail drawer. A daily clean-up at 08:17 UTC.
- **Terminal:** command line, clocks and price strip on every page; `/monitor`, `/markets`, `/panel/:code`, `/chart/:symbol`, `/compare` and `/help`. 20 panels, 50 instruments. Commands with a subject, such as `JAPAN DES`.
- **Today:** `/`, `src/client/today/`, `routes/today.ts`. The map is at `/map`. See decision 56.
- **Command menu:** `Ctrl+K`, `components/command-menu.tsx`. Suggestions come from `find/suggest.ts`. See decision 55.
- **Weather:** `/weather`, city table, and radar, temperature and clouds on the map.
- **Countries:** `/country/:code`.
- **Graph:** `/graph`, `src/client/graph/`. `build.ts` makes it from lookup answers, `drawing.tsx` is the only code that uses Cytoscape.
- **Watchlist:** `/watchlist`, `src/client/watchlist/`, `routes/watchlist.ts`, `jobs/check-watchlist.ts` on a trigger every 5 minutes. Guests keep theirs in the browser. See decision 54.
- **Smart search:** suggestions, one-kind searches (`@ ! # ~`), `/api/search/:source`, `/find` across the live data, a CVE check against CISA's list, and AI answers to questions. Mistral with an optional key, otherwise Workers AI.
- **Opening eye:** `src/client/intro/`, on every page load. `components/eye-logo.tsx` is the small one that follows the cursor or finger, with moods from `intro/mood.ts`.
- **Alerts:** `/alerts`, `routes/alerts.ts`, and `jobs/check-alerts.ts` on a trigger every 15 minutes. At most 25.
- **Headline archive:** `/archive`, `routes/headlines.ts`. The browser picks and saves; `components/background.tsx` does it on every page.
- **Guest passes:** `auth/guest.ts` (codes, sessions and what guests may use), `routes/guests.ts`, and a section on System status.
- **Source health:** `/sources`, `routes/health.ts`, `shared/health.ts`. Linked from System status.
- **Cases:** `/cases` and `/cases/:id` (`src/client/cases/`), `routes/cases.ts`, `shared/cases.ts`. `cases/saver.tsx` is the bar and Save buttons on the results page, `cases/report.ts` writes the four exports in the browser.
- **Buzz:** `/buzz`, `src/client/buzz/`. Seven panels, and `hype.ts`, which finds topics on several lists and asks Wikipedia which are not people.
- **16-bit look:** in `src/client/index.css`, outside any layer: `.frame`, `.title-bar` and the rules for buttons and inputs.
- **War maps:** 14 wars, towns by side, estimated fronts, a Wars tab, satellite and city lights backgrounds, night shading.
- **Explanations:** `src/client/ai/`. AI summaries that write themselves, a line for each trend, **Explain** on every table, and fixed texts for lookups. See decision 52.
- **Map:** 19 layers, news headlines and AI briefings. `/api/map/:feed` and `/api/briefing`. MapLibre loads only on the map page (about 280 KB compressed).
- **Client:** shell, results page with one panel per source, sign-out, themes, System status page, not-found page, and error handling that covers an ended session.
- **Tooling:** 698 Vitest tests, 161 Playwright runs, a bundle check, a CI workflow, Dependabot, gitleaks.

## Checked on the live site

Reported by the owner on 2026-12-31:

- GitHub sign-in works end to end, and so does signing out and back in. System status shows "Protected" and "Up to date".
- A private window gets only a sign-in message, on the site and on `/api/system`.
- The live log showed no `token_not_revoked`, so GitHub accepted the revocation.
- CPU time is about 2 ms per request. The limit is 10 ms. The later phases add work, so check again.

## Tested against the real sources

On 2026-12-31 the production build, running in the local Workers runtime, asked Cloudflare DNS and five registries (Verisign, PIR, Nominet, ARIN, RIPE NCC) for real domains, addresses and an AS number. Names that do not exist came back as empty, and `.io` as unavailable. The cache, usage counts and cron job worked in the same run.

For phases 3 and 4, every panel, chart and map layer, the headlines, the background map, and camera pictures from Finland, London and Singapore loaded the same way, in a real browser.

The heat, displaced, EPSS and NASA picture sources did too. Wikipedia's maps were read live with the same request and code, outside the browser: all 14 wars. The browser itself used a saved copy, because Wikipedia limits the shared address of the build container.

The Buzz page's eight lists loaded the same way on 2026-12-31.

Phase 5: crt.sh, Cert Spotter, RIPEstat (addresses and networks) and Shodan InternetDB answered the same way on 2026-12-31.

Phase 7: real answers about two domains and an address were saved to a case, 422 findings, and exported in all four formats on 2026-12-31. A case at its limit refused more and said so.

The AI summaries on Buzz, Monitor, Markets and a country page were written by Mistral from live data on 2027-01-01, in 5 to 11 seconds. Three mistakes led to clearer rules.

Phase 8: urlscan.io (a domain, an address, a web address and a hash) and GreyNoise answered the same way on 2027-01-01.

Phase 9: the graph of a real domain, and first checks of a domain and two CVEs, worked the same way on 2027-01-01.

## What has not been tested

- **Today: towns that changed hands.** Wikipedia refused the build container, so the comparison was run on saved maps. In your browser, a war should appear a few days after you first press "I’m caught up".
- **Today: the AI summary with a real model.** The Mistral key of the build environment was refused (401) on 2027-01-02.
- **A screen reader.** Only automatic accessibility checks and the keyboard were used.
- **Deploying by someone else** than the owner, from nothing.
- **The daily checks on Cloudflare.** The timer, its CPU time, and whether Cert Spotter answers Cloudflare's shared addresses. A day after adding a domain, its line on the Watchlist should say when it was checked.
- **A real change.** Changes were made up in tests. Real sources gave only first answers.
- **Short YouTube videos.** Needs a key. Only the refusals are real.
- **AI summaries from Cloudflare alone.** Its 20 answers a day are soon used when summaries write themselves. They then stop with 10 left.
- **Wikipedia's few words about rising articles,** in a real browser. Most articles on Buzz should have them, and people should not.
- **URLhaus and ThreatFox with a real key.** The tests use the examples in their documentation. After adding the key, look up something listed on urlhaus.abuse.ch. If a panel says "unexpected format", note which one.
- **urlscan.io and GreyNoise from Cloudflare’s shared addresses.** They may say "rate limited" when others used up the limit.
- **Reports in Excel, Word or a Markdown viewer.** The files were read and the web page was opened and printed to PDF in Chromium.
- **CPU time of opening a full case** (500 findings) on Cloudflare.
- **The Wayback Machine with a real answer.** It refused every connection from the build container. The code follows its documentation. It may refuse Cloudflare too; the panel then says unavailable and links to the Archive.
- **crt.sh, Cert Spotter and RIPEstat from Cloudflare's shared addresses,** and the CPU time of large certificate lists there.
- **The "is it a person" check on the Buzz page with real answers.** Wikipedia limits the build container's address, so it is tested with made-up answers. In your browser, a famous person in "In several places at once" should have no archive or alert link. If one does, note the name.
- **The Buzz sources from Cloudflare's shared addresses.** Google, Wikimedia and CoinGecko are the likeliest to refuse. The panel would say so.
- **Forecasts and city weather with real data.** Open-Meteo refused the build container's shared address all day. The code follows its documentation and is tested with made-up answers of that shape. Open `/weather` after deploying; if it says unavailable, note the message.
- **CPU time of `calendar-eu` and `cves`,** close to 1 MB each, on Cloudflare.
- **Wikipedia's maps in the owner's browser.** If the layer says unavailable, wait a minute and try again.
- **How right the estimated fronts are.** They were looked at, not compared with a professional map.
- **CPU time of `heat`,** a 4.5 MB file, on Cloudflare.
- **The quality of Cloudflare's AI answers.** It runs, but on the live site it gave no answer to "what happened in Sudan today" with 60 items about Sudan. The rules were reworded after that and tested only with Mistral. Tests cover the rules around the model, not how good its writing is.
- **Phases 2 to 4 on Cloudflare.** Check that CPU time stays under 10 ms, above all for `conflicts` and `cameras-london`, the largest feeds, and `exploited` and `weather-us`. Check whether sources refuse Cloudflare's shared addresses; adsb.lol allows 500 requests a day per address, Launch Library 15 an hour, and Kraken about one a second.
- **The map feeds under `npm run dev`.** In the build container only GDELT answered in development mode; the others failed there, and the cause was not confirmed. The page and background map worked. Try it on a normal computer.
- **The other registries**, including APNIC, LACNIC and AFRINIC.
- **Real rate limiting, timeouts and server errors.** Covered by tests only.
- **The registries' terms** were not all read in full. See `SOURCES.md`. Nominet’s findings cannot be saved, because its terms forbid it. For the terminal's sources, `SOURCES.md` says which terms were not found.

## What does not exist yet

Company accounts, daily checks of addresses and networks, notifications while the site is closed, saved searches, SEC EDGAR, and tables for KEV and OFAC (the KEV panel reads the live file). Real exchange prices and oil (no free source without a key). On the map: worldwide ships (no free feed), sanctions, and a time range for recorded conflict.

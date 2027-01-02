# Audit against the definition of done

Done on 2027-01-02, at the end of phase 10. The lines are those of `docs/SPEC.md`. "Live" means real sources, asked by the production build in the local Workers runtime. Nothing here was measured on Cloudflare unless it says so.

| Line | Result |
|---|---|
| Clone to deployed site with only the README, no card | Met up to the upload. The README had gaps, now fixed |
| Domain, IP, CVE and company return live, sourced results | Met |
| Turning off any one source leaves the rest working | Met |
| Signed-out visitors reach no page or API route | Met |
| No secret in the client files or Git history | Met |
| A case exports with its source appendix | Met |

## 1. From clone to deployed site

- A fresh clone of `main` installed in 10 seconds (`npm ci`, no vulnerabilities), started with `npm run dev`, and answered on `/`, `/api/session` and `/api/system` with all ten migrations applied. No Cloudflare account was used.
- The same clone built and passed `wrangler deploy --dry-run`: 250 KB compressed.
- **Fell short, now fixed in the README:** there was no clone step, `cp` does not exist in the Windows command prompt it told people to use, comments after commands would have been read there as part of them, and it did not say that the `database_id` in the repository must be replaced.
- **Not shown:** nobody but the owner has deployed it. Creating the accounts, the database, the GitHub app and the secrets cannot be tried from here. The last README steps are as the owner followed them, apart from the changes above.

## 2. Live, sourced results

Every finding was checked for a source name, an https source address, a retrieval time and a raw value. None lacked one.

| Search | Answered | Did not |
|---|---|---|
| `debian.org` | RDAP 12 findings, DNS 22, urlscan.io 30, crt.sh 20, Cert Spotter 159 (asked separately) | Wayback Machine: status 500, shown as unavailable |
| `9.9.9.9` | RDAP 7, RIPEstat 3, urlscan.io 30, Shodan InternetDB 3 | GreyNoise runs on a click, and was not asked |
| `CVE-2021-44228` | NVD 5, EPSS 3 | |
| `Siemens` | GLEIF 20 | |

URLhaus and ThreatFox need a key and have never answered live. The Wayback Machine has never answered from the build container.

## 3. Turning off any one source

- A browser test takes each of the 14 sources in turn, once as down and once as removed. Every other source of that search must still show its finding, and the one that is down must say "Unavailable".
- Another makes each feed of the Monitor fail in turn. All 20 panels must stay, and only the ones that use that feed may say "Unavailable".
- It also happened live: the Wayback Machine failed while the rest answered.

## 4. Signed-out visitors

- A test reads the app's own list of routes and asks for each without a session, so a new route cannot be forgotten. All are refused with 401, except the four of sign-in itself: start, callback, guest sign-in and that page's stylesheet.
- On the live site, 20 addresses, among them every kind of API route that can be read, answered 401 on 2027-01-02. Routes that write were not tried there.

## 5. Secrets

- The build check looks for the names of all secrets and for the local sign-in bypass in the built files. It passed.
- gitleaks found nothing in the whole Git history. Its one exception is a made-up key in an old test.
- No `.dev.vars` or `.env` file was ever committed.
- **Not a secret, but worth knowing:** the owner's email address is public as the author of the merge commits. GitHub adds it. To stop that for new ones, turn on "Keep my email addresses private" in GitHub's email settings.

## 6. Case export

- Live: four searches saved to one case, exported as Markdown, CSV, JSON and a web page. The Markdown has each source's address, retrieval time and terms, a list of sources that did not answer and why, and the limitations. Findings from Nominet were left out, and the report says so.
- Tests cover defanging, spreadsheet formulas, hostile text and ratings.

## Where the app differs from the specification

| Specification | What exists | Why |
|---|---|---|
| SEC EDGAR and OFAC | Not built. Companies are looked up in GLEIF only | Phase 6, skipped by the owner |
| KEV loaded nightly through GitHub Actions | The live file is read instead | Phase 6 was skipped. Decision 51 |
| GDELT article search | GDELT's headline files, on the map and in the archive | See `SOURCES.md` and decision 43 |
| Cloudflare Access | GitHub sign-in | Access wants a payment card. Decision 1 |
| One cron trigger | Three of the five allowed | Each run has its own 10 ms of CPU. Decisions 42 and 54 |
| TanStack Table | Plain tables | Not needed |
| A calm look without decorative effects | A 16-bit look with an eye | The owner's wish. Decision 44 |
| WCAG 2.2 AA | Automatic checks pass in both themes | Nobody has tried it with a screen reader |

What was never tested on Cloudflare itself is listed in `docs/HANDOFF.md`. The most important is CPU time: the last figure is from phase 2.

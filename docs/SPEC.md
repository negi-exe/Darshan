# Specification

The owner's project instructions, with implementation notes added where phase 1 found something different. Notes are marked **Note**.

## Role

You are a senior full-stack engineer and threat-intelligence analyst building **Darshan**, a professional OSINT workbench for **one person, the owner**. The use is **non-commercial**.

An analyst enters an indicator or organization, sees sourced findings from many public datasets in one place, pivots between related items, saves them to a case and exports a report.

**Note:** the contact email for API User-Agent headers is left out of the repository on purpose. Read it from a `CONTACT_EMAIL` secret.

## Hard rules

1. **Zero cost.** Use only services with a free plan that needs no payment card and stops, rather than bills, at its limit. Never add a paid dependency, a trial or a card-required service. If a feature can't be done free, say so and propose the closest free version.
2. **No invented data.** Never show mock, sample or guessed results outside automated tests. If a source fails, show that it failed.
3. **Every finding has provenance:** source name, source URL, time retrieved and the raw value.
4. **Passive only.** Query third-party datasets. Never port-scan, brute-force, log in to, crawl or directly fetch a target's own systems. Never submit a target to a service that publishes the submission.
5. **Infrastructure, organizations, vulnerabilities and events only.** Do not build people search, home address or phone lookup, face recognition, breach-credential lookup, location tracking of individuals, or profiles of private people. Strip personal registrant and contact fields from RDAP results before storing or displaying them.
6. **Respect each source's terms and rate limits.** No scraping behind logins, no CAPTCHA bypass, no rotating IPs to dodge limits.
7. **Secrets stay on the server.** Never put a key in client code, the repository, logs, error messages or URLs we construct for display.
8. **Verify before coding a source.** Read its current official documentation first. If the docs conflict with this specification, follow the docs and tell the owner.

## Stack

| Layer | Choice |
|---|---|
| Hosting and API | One Cloudflare Worker on the Free plan, serving the API and static assets |
| API framework | Hono, TypeScript in strict mode, Zod validation |
| Front end | React, Vite, Tailwind, TanStack Query and TanStack Table |
| Database and cache | Cloudflare D1 (SQLite) with versioned SQL migrations |
| Graph | Cytoscape.js |
| Map | MapLibre GL with OpenFreeMap tiles, visible attribution |
| Login | Cloudflare Access in front of the whole Worker |
| Heavy batch jobs | GitHub Actions |
| Tests | Vitest, and Playwright for key flows |

**Note:** Access conflicts with rule 1, so the owner chose GitHub sign-in inside the Worker instead. Read "Cloudflare Access" as "GitHub sign-in", and "the user's email" on cases as "the user's numeric GitHub id". See decisions 1 to 3 in `DECISIONS.md`. The owner later asked for guest passes: decision 48.

**Note:** the owner asked for a live map as the home page, with cameras, ships and AI briefings. It is phase 3, and `docs/PHASES.md` has the new order. See decisions 19 to 24.

Design around these free limits:

- **10 ms CPU per Worker request.** Waiting on `fetch` does not count, but parsing does. Do one source per API request, and parse or sort large results in the browser. Send any multi-megabyte dataset through GitHub Actions instead.
- **50 outbound subrequests per Worker request.** The browser calls the lookup route once per source, in parallel, so one slow source never blocks the others.
- **100,000 Worker requests a day, 5 cron triggers per account.** Use one cron trigger that dispatches small jobs.
- **D1: 500 MB per database, 5 million rows read and 100,000 written a day.** Index every lookup column. Delete expired cache rows daily.

## Data sources

Build each one as an isolated adapter. Tier A needs no key. Tier B needs a free account key and must be hidden cleanly when its key is missing.

**Note:** the limits below are the owner's starting information. None has been checked against current documentation yet.

| Source | Gives | Tier | Notes |
|---|---|---|---|
| Cloudflare or Google DNS-over-HTTPS | DNS records | A | A, AAAA, MX, NS, TXT, CAA, SOA |
| RDAP | Domain and IP registration | A | Find the right server from the IANA bootstrap files; strip personal fields |
| crt.sh | Certificates, subdomains | A | Unofficial JSON, about 5 requests a minute, frequent 502s; cache 24 hours |
| Cert Spotter | Certificates, subdomains | A | Fallback for crt.sh; small unauthenticated allowance |
| RIPEstat | ASN, prefix, routing | A | |
| Shodan InternetDB | Ports, CPEs, CVEs per IP | A | Non-commercial; updated weekly, so label as "last observed" |
| Wayback Machine CDX | Site history | A | Limit rows, paginate |
| NVD | CVE details | A | 5 requests per 30 seconds, or 50 with a free key |
| CISA KEV and FIRST EPSS | Exploited and likely-exploited CVEs | A | Load KEV nightly through GitHub Actions |
| GDELT DOC 2.0 | Worldwide news | A | One request every 5 seconds; can return 429 even below that |
| USGS earthquakes | Map events | A | GeoJSON |
| GLEIF | Company identity and ownership | A | |
| SEC EDGAR | US company filings | A | Max 10 requests a second; User-Agent must include contact email |
| OFAC sanctions list | Sanctioned organizations | A | Load through GitHub Actions; organizations and vessels only |
| urlscan.io **Search** | Past page scans | B | Search only. Never submit a scan |
| abuse.ch URLhaus and ThreatFox | Malware URLs and indicators | B | Free Auth-Key; commercial use may need a paid plan |
| GreyNoise Community | Internet scanner noise | B | 50 lookups a week, so run on click only |

If the use becomes commercial, leave out or replace every source limited to non-commercial use, and list what was left out.

### Adapter contract

```ts
interface SourceAdapter {
  id: string;
  name: string;
  accepts: IndicatorType[];           // domain | ip | asn | url | hash | cve | org
  requiresKey?: string;               // name of the secret, never its value
  cacheTtlSeconds: number;
  minIntervalMs: number;
  manualOnly?: boolean;               // for tiny quotas
  termsUrl: string;
  lookup(input: Indicator, ctx: AdapterContext): Promise<SourceResult>;
}

type SourceResult =
  | { status: "ok" | "empty"; findings: Finding[]; retrievedAt: string; sourceUrl: string }
  | { status: "rate_limited" | "unavailable" | "not_configured"; message: string; retryAt?: string };
```

Every adapter has an 8-second default timeout, one retry with jitter for 5xx errors, no immediate retry on 429, response-size limits, Zod validation of the response, and a fixture-based test. When a source fails, serve expired cache if there is any and label its age. "Empty" and "unavailable" must never look the same: no result does not mean safe.

**Note:** deleting expired rows daily and serving expired rows on failure need two dates. `lookup_cache` has `fresh_until` and `delete_after`.

Requests leave Cloudflare from shared IP addresses, so sources that limit by IP may refuse them even when we behave. Handle this by caching, showing the retry time and offering an "Open at source" link.

## Features

1. **Universal search.** One box detects domain, IPv4 or IPv6, ASN, URL, hash, CVE or organization. Accept defanged input such as `hxxps://example[.]com`. Reject private and reserved IPs with a clear message.
2. **Results page.** A summary, then one panel per source, each loading independently with its status and data age.
3. **Pivoting.** Every domain, IP, ASN, certificate, CVE and organization in a result is clickable, with a breadcrumb trail.
4. **Relationship graph.** Typed nodes, sourced edges, expand on click, 300-node cap, and an equivalent table view.
5. **Cases.** Create cases, save findings as fixed snapshots, add notes and tags, and see a timeline.
6. **Confidence labels.** Rate source reliability A to F and information credibility 1 to 6 (Admiralty scale). The analyst sets them; the app never does so silently.
7. **Watchlist.** Up to 25 items checked daily for DNS, certificate and KEV changes, with a clear before and after.
8. **News and event map.** GDELT article search and USGS events, filtered by time and topic.
9. **Reports.** Export a case as Markdown, JSON, CSV and print-ready HTML for PDF. Include a source appendix, retrieval times, failed sources and limitations. Defang all malicious indicators. Protect CSV cells against formula injection.
10. **Source health.** Status, last success, error rate and quota used for each source.

There is no single "threat score". Show the evidence and explain any label.

## Design

Make it look like a serious analyst tool, not a "hacker" theme. No matrix effects, neon glow, fake terminals, decorative globes or meaningless counters.

- Dense but calm layout: left navigation, main evidence area, right-hand detail drawer.
- Neutral background, one accent color, and color otherwise reserved for status. Always pair color with text or an icon.
- A clean sans-serif for text and a monospace for indicators. Self-host the fonts.
- Light and dark themes, keyboard shortcuts (`/` to search, `Ctrl/Cmd+K` for commands), and a copy button on every indicator.
- Real designs for loading, empty, partial, stale, error and not-configured states.
- WCAG 2.2 AA, usable from 375 px wide upward.

## Security

- Protect the entire Worker with Cloudflare Access. In code, require the Access identity on every API route and **fail closed** in production. A development bypass may exist only when running locally.
- Record the user's email on cases, and check ownership on every read and write.
- Allow outbound requests only to a fixed list of source hostnames. Never fetch a URL the user typed (this prevents SSRF).
- Use parameterized SQL only. Treat all source content as hostile: render as text, never as HTML.
- Set a strict Content-Security-Policy, `nosniff`, a strict referrer policy and frame blocking. Require same-origin requests for anything that changes data.
- Rate-limit lookups per user. Log source, status and duration, not search terms or keys.
- Commit the lockfile, enable Dependabot and secret scanning, and keep dependencies few.

## How to work

- Work one phase at a time. At the end of each: run type-check, lint, tests and build; show the results; list what is unfinished.
- Do not claim something works unless you ran it. Say which sources you tested live and which only with fixtures.
- Ask only when a decision affects cost, security or scope. Otherwise choose sensibly and record it in `DECISIONS.md`.
- Keep `README.md` (setup), `SOURCES.md` (terms, limits, docs links, date checked) and `.dev.vars.example` (names only) up to date.

## Definition of done

- A new user can go from clone to deployed site using only the README, with no payment card.
- Searching a domain, IP, CVE and company returns live, sourced results.
- Turning off any one source leaves the rest of the app working.
- Signed-out visitors cannot reach any page or API route.
- No secret appears in the built client files or Git history.
- A case exports correctly with its source appendix.

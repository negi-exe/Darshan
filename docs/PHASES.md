# Phases

Suggested order and ready-to-paste prompts. If you already have your own phase list, use that and delete this file. Start each phase in a fresh session (`/clear`), and commit at the end of each.

Phase 1 is done.

## Phase 1b: first deployment

```text
Read docs/HANDOFF.md. Walk me through the README's "Put it online" steps one at a time, waiting for me at each. I will enter the secrets myself. Ask before any command that changes the live site. When it's up, confirm that a signed-out visitor gets only the sign-in page, that I can sign in and out with GitHub, that System status shows "Protected" and "Up to date", that the logs have no "token_not_revoked" line, and check the CPU time in the Worker's metrics. Fix the README wherever it was wrong, and update docs/HANDOFF.md.
```

## Phase 2: search, adapter framework, DNS and RDAP

```text
Build phase 2. Read docs/SPEC.md and .claude/rules/sources.md first.

1. Indicator detection in src/shared: domain, IPv4, IPv6, ASN, URL, hash, CVE, organization. Accept defanged input. Reject private and reserved IPs with a clear message. Test it heavily, including internationalized domains.
2. The adapter framework: contract, fixed outbound allowlist, timeout, size limit, retry, cache with stale fallback, shared rate state in D1, per-user rate limit, and usage counts. One route: /api/lookup/:source. Send the indicator in the request body, not the URL.
3. Two adapters: DNS over HTTPS and RDAP. Strip personal fields from RDAP before caching.
4. A search box (press / to focus) and a results page with one independent panel per source. Design the loading, empty, partial, stale, rate-limited, error and not-configured states.
5. One cron trigger that deletes expired rows.

Read each source's documentation first and tell me where it differs from the spec. Test both sources live, then stop.
```

## Phase 3: infrastructure sources and pivoting

```text
Build phase 3: adapters for crt.sh, Cert Spotter (fallback for crt.sh), RIPEstat, Shodan InternetDB and the Wayback Machine CDX. Label InternetDB results "last observed". Make every domain, IP, ASN and certificate clickable, with a breadcrumb trail, and add a copy button to every indicator and the right-hand detail drawer. Watch CPU time on large certificate lists: limit rows on the server and sort in the browser. Read each source's documentation first, test each one live, then stop.
```

## Phase 4: vulnerabilities and organizations

```text
Build phase 4: adapters for NVD, FIRST EPSS, GLEIF and SEC EDGAR. Load CISA KEV and the OFAC list through scheduled GitHub Actions into new D1 tables: organizations and vessels only, and drop every individual before anything is stored. Use a Cloudflare token limited to this database. An import that fails or looks too small must keep the old data and show its age. EDGAR needs a contact email in its User-Agent: add a CONTACT_EMAIL secret and never put the address in the repository. Read each source's documentation first, test live, then stop.
```

## Phase 5: cases, ratings and reports

```text
Build phase 5: cases with saved findings, notes, tags and a timeline, using the existing tables. Check ownership on every read and write, and test that another owner's case looks the same as one that does not exist. Admiralty ratings start blank and only I set them. Save each source's status with the case, including failures. Export as Markdown, JSON, CSV and print-ready HTML with a source appendix, retrieval times, failed sources and limitations. Defang malicious indicators and protect CSV cells against formula injection. Then stop.
```

## Phase 6: sources that need a key, and source health

```text
Build phase 6: adapters for urlscan.io Search (search only, never submit), abuse.ch URLhaus and ThreatFox, and GreyNoise Community (runs on click only). Hide each one cleanly when its key is missing. Add the source health page: status, last success, error rate and quota used. I will add the keys myself; tell me where to get each one and confirm it needs no payment card. Then stop.
```

## Phase 7: graph and watchlist

```text
Build phase 7: the relationship graph with Cytoscape.js (typed nodes, sourced edges, expand on click, 300-node cap, equivalent table view) and the watchlist (25 items, checked daily for DNS, certificate and KEV changes, with before and after). Spread the checks so no cron run passes 10 ms of CPU or 50 outbound requests. A source that fails must not be recorded as a change. Then stop.
```

## Phase 8: news, map and final audit

```text
Build phase 8: GDELT article search and USGS events on a MapLibre map with OpenFreeMap tiles and visible attribution, filtered by time and topic. Change the CSP only as far as the map needs. Add the Ctrl/Cmd+K command menu. Then audit the whole app against the definition of done in docs/SPEC.md. Go through it line by line, give evidence for each, and list anything that falls short.
```

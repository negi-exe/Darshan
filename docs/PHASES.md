# Phases

Suggested order and ready-to-paste prompts. If you already have your own phase list, use that and delete this file. Start each phase in a fresh session (`/clear`), and commit at the end of each.

Phases 1, 1b, 2, 3, 4, 5, 7 and 8 are done. The owner skipped phase 6. The live map (3) and the terminal (4) were added at the owner’s request, so the later phases each moved by two.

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

## Phase 3: live map

Built from the owner's request for a live world map like worldmonitor.app, with cameras, ships and AI briefings, all free. See decisions 19 to 24 in `DECISIONS.md`.

Possible addition, free with a key the owner would have to create: more webcams (Windy, which shows ads).

## Phase 4: terminal

Built from the owner's request for as much free live data as possible, presented like a Bloomberg terminal: a command line, clocks and prices on every page, a monitor of 15 live panels, price charts, four more map layers and faster updates. See decisions 25 to 30.

Possible addition, free with a key the owner would have to create: real exchange prices for US shares.

Added after it, also at the owner's request: the smart search and Mistral (decisions 31 and 32), then the opening eye, war fronts, satellite pictures and more map data (33 to 35). Decision 36 notes what the planned voice assistant would need. Then commands with a subject, weather, country pages, outside searches, comparison and a watchlist in the browser (37 to 41). NVD and GLEIF moved here from phase 6.

Then alerts, the headline archive and the 16-bit look (42 to 45), and the Buzz page and the eye’s moods (46, 47), and guest passes (48).

Possible next, all free: notifications while the site is closed (web push), and company accounts from the SEC (needs a contact email from the owner).

## Phase 5: infrastructure sources and pivoting

Done. See decision 49.

```text
Build phase 5: adapters for crt.sh, Cert Spotter (fallback for crt.sh), RIPEstat, Shodan InternetDB and the Wayback Machine CDX. Label InternetDB results "last observed". Make every domain, IP, ASN and certificate clickable, with a breadcrumb trail, and add a copy button to every indicator and the right-hand detail drawer. Watch CPU time on large certificate lists: limit rows on the server and sort in the browser. Read each source's documentation first, test each one live, then stop.
```

## Phase 6: vulnerabilities and organizations

Skipped on 2027-01-01, because it needs a contact email for the SEC and a Cloudflare token.

```text
Build phase 6: an adapter for SEC EDGAR (NVD and GLEIF exist). Load CISA KEV (phase 4 only shows it live) and the OFAC list through scheduled GitHub Actions into new D1 tables: organizations and vessels only, and drop every individual before anything is stored. Use a Cloudflare token limited to this database. An import that fails or looks too small must keep the old data and show its age. EDGAR needs a contact email in its User-Agent: add a CONTACT_EMAIL secret and never put the address in the repository. Read each source's documentation first, test live, then stop.
```

## Phase 7: cases, ratings and reports

Done. See decision 50.

```text
Build phase 7: cases with saved findings, notes, tags and a timeline, using the existing tables. Check ownership on every read and write, and test that another owner's case looks the same as one that does not exist. Admiralty ratings start blank and only I set them. Save each source's status with the case, including failures. Export as Markdown, JSON, CSV and print-ready HTML with a source appendix, retrieval times, failed sources and limitations. Defang malicious indicators and protect CSV cells against formula injection. Then stop.
```

## Phase 8: sources that need a key, and source health

Done. See decision 51.

```text
Build phase 8: adapters for urlscan.io Search (search only, never submit), abuse.ch URLhaus and ThreatFox, and GreyNoise Community (runs on click only). Hide each one cleanly when its key is missing. Add the source health page: status, last success, error rate and quota used. I will add the keys myself; tell me where to get each one and confirm it needs no payment card. Then stop.
```

## Phase 9: graph and watchlist

```text
Build phase 9: the relationship graph with Cytoscape.js (typed nodes, sourced edges, expand on click, 300-node cap, equivalent table view) and move the watchlist from the browser to D1 (25 items, checked daily for DNS, certificate and KEV changes, with before and after). Spread the checks so no cron run passes 10 ms of CPU or 50 outbound requests. A source that fails must not be recorded as a change. Then stop.
```

## Phase 10: command menu and final audit

```text
Build phase 10: add the Ctrl/Cmd+K command menu. Then audit the whole app against the definition of done in docs/SPEC.md. Go through it line by line, give evidence for each, and list anything that falls short.
```

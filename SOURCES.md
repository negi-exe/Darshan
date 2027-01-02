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
| [Nominet](https://nominet.uk/rdap-tos) | No high-volume automated queries. **Forbids copying or reusing any part of the database without permission**, so its findings cannot be saved to a case | The page, 2026-12-31 |
| [ARIN](https://www.arin.net/resources/registry/whois/tou/) | For operational and technical research, and finding who runs resources used unlawfully. No commercial use. **Must not be republished**; passing data on needs equally strict terms. Reports say so | The page, 2026-12-31 |
| [RIPE NCC](https://docs.db.ripe.net/RIPE-Database-Acceptable-Use-Policy) | 1,000 personal data sets per IP address per 24 hours, then blocked. Its answers contain contacts, which count even though Darshan discards them | Search summary only |

Darshan sends one request per lookup, only when the analyst searches, and keeps the answer for 24 hours.

The [Public Suffix List](https://publicsuffix.org/) decides which part of a name was registered. It comes with the `tldts` package (MIT), so Dependabot keeps it current. `npm run rdap:servers` refreshes the registry list; review the change and commit it.

### EPSS (FIRST)

Checked and tested live 2026-12-31. [Documentation](https://api.first.org/epss/). Free, no key. Gives a CVE's estimated chance of being attacked in the next 30 days. A new estimate comes out daily; answers are kept for 12 hours.

### NVD

Checked and tested live 2026-12-31. [Documentation](https://nvd.nist.gov/developers/vulnerabilities), [terms](https://nvd.nist.gov/developers/terms-of-use). Free, no key: 5 requests in 30 seconds per IP address. Used for one CVE's description, severity and weakness, and to search the text of CVEs from the last 120 days, the longest period one request may cover. Must show: "This product uses the NVD API but is not endorsed or certified by the NVD."

### GLEIF

Checked and tested live 2026-12-31. [Documentation](https://www.gleif.org/en/lei-data/gleif-api), [terms](https://www.gleif.org/en/meta/lei-data-terms-of-use). Free, no key, CC0, 60 requests a minute. The register of legal entity identifiers. A sole proprietor is a person, so those are dropped on the server, and only the city and country of an address are kept.

### crt.sh (certificates)

Checked and tested live 2026-12-31. No key and no written documentation. Its operator, Sectigo, answers in [its forum](https://groups.google.com/g/crtsh): [automated use is accepted](https://groups.google.com/g/crtsh/c/puZMuqBaWOE), and in 2023 the limit was [5 requests a minute per IP address](https://groups.google.com/g/crtsh/c/NZJntKrBdmg), which may be lowered. Answers took between 2 seconds and more than 40, so Darshan waits 20, leaves 12 seconds between requests and keeps answers for a day. Expired certificates are left out to keep answers small. Certificates can name people, so only host names under the domain are kept.

### Cert Spotter (stand-in for crt.sh)

Checked and tested live 2026-12-31. [Documentation](https://sslmate.com/help/reference/ct_search_api_v1). Without a key: "a limited number" of queries an hour "for personal or evaluation purposes". Its answers said 10. A free account gives 100 an hour. One answer holds 100 certificates; Darshan reads one. It is asked only when crt.sh fails, or by hand.

The daily watchlist check asks it too, checked 2027-01-01: its documentation says to pass the id of the last certificate as `after` and to repeat until the answer is empty. It also says that from 2027 `cert_sha256` can be null, so Darshan no longer needs it. A free account allows 10 whole-domain requests an hour, no more than without one.

### Older versions of Wikipedia's war maps

For the Today page, checked 2027-01-02. The [revisions documentation](https://www.mediawiki.org/wiki/API:Revisions) allows asking for up to 50 versions by `revids`. Darshan asks for about 15 at most, and only when a map was edited. Same terms and limits as the maps themselves. Wikipedia refused the build container, so this is tested with saved answers only.

### CISA KEV in the watchlist

Checked and tested live 2027-01-01. The same file as the Exploited vulnerabilities panel, read once a day when a CVE is watched. It has a `count`, which Darshan compares with what arrived.

### RIPEstat (routing)

Checked and tested live 2026-12-31. [Documentation](https://stat.ripe.net/docs/data-api/ripestat-data-api), [terms](https://www.ripe.net/about-us/legal/ripestat-service-terms-and-conditions/). No key. No limit, but register above 1,000 requests a day; 8 at once per IP address. No commercial use or redistribution without permission. The calls used are `network-info`, `reverse-dns-ip`, `as-overview`, `announced-prefixes` and `asn-neighbours`, at most 5 for one lookup. Some answers for busy networks took more than 15 seconds; the panel then says which part is missing. A network's registered holder can be a person, so only its short name is kept.

### Shodan InternetDB (open ports)

Checked and tested live 2026-12-31. [Documentation](https://internetdb.shodan.io/). No key. "Free for non-commercial use". Updated once a week, so everything is labelled "last observed". No limit is published. 404 means nothing known.

### Wayback Machine (saved pages)

Checked 2026-12-31. [Documentation](https://github.com/internetarchive/wayback/tree/master/wayback-cdx-server). No key. **Not tested live:** it refused every connection from the development machine. The Archive said in September 2026 that it [blocks high-volume automated traffic with 429](https://blog.archive.org/2026/09/15/an-update-on-wayback-machine-access/) and that this sometimes catches others by mistake, so it may refuse Cloudflare's shared addresses too. No limit is published. Darshan sends at most 2 requests for a lookup, one lookup every 5 seconds, and keeps answers for a day. Its [terms](https://archive.org/about/terms.php) could not be read by a program; read them in a browser.

### URLhaus and ThreatFox (abuse.ch)

Checked 2027-01-01. Documentation: [URLhaus](https://urlhaus-api.abuse.ch/), [ThreatFox](https://threatfox.abuse.ch/api/). [Terms](https://abuse.ch/terms-of-use/): free for not-for-profit use within fair use, without a published number; no derivative works, and no AI training on the data. One free Auth-Key from [auth.abuse.ch](https://auth.abuse.ch/) works for both, in the `Auth-Key` header. No page seen asks for a payment card, and none says outright that none is needed. **Not tested with a key:** the tests use the examples in the documentation. Live, a missing key gave 401 and a wrong one 403 with `unknown_auth_key`. ThreatFox’s way of saying "nothing" is not documented; `no_result` and `no_results` are both read that way, and anything else unknown as a failure. ThreatFox drops entries after six months. Neither knows IPv6 by its documentation. Reporters’ names are not kept.

### urlscan.io (past scans)

Checked and tested live 2027-01-01. [Fields](https://docs.urlscan.io/pages/search-api-reference), [query syntax](https://urlscan.io/docs/search/), [terms](https://urlscan.io/terms/): personal, non-commercial use, and no systematic collecting into a database. Search only. Without an account: 30 searches a minute, 100 an hour and 500 a day per IP address ([quotas](https://urlscan.io/user/quotas/)), and only the last 30 days. A free account is optional; its key goes in the `API-Key` header. Answers took 2 to 9 seconds. Whole web addresses are searched in `page.url.keyword` and `task.url.keyword`, which work but are not in the documentation. Hashes are SHA-256 only.

### GreyNoise Community (internet scanners)

Checked and tested live 2027-01-01. [Documentation](https://docs.greynoise.io/docs/using-the-greynoise-community-api), [terms](https://www.greynoise.io/terms): non-commercial use, not to be made available to others, no AI training. No account: its headers said 25 lookups, renewed after a week, per IP address; the documentation gives examples of 10 and 100 a day. An account raises it to 50 a week, but a key needs a business email. IPv4 only. 404 means not seen.

## Map sources

Checked 2026-12-31, and tested live the same day through the production build. No keys. The Worker fetches these and the browser parses them. Refresh times are for an open page.

| Layer | Source | Refresh | Terms and attribution | Good to know |
|---|---|---|---|---|
| Earthquakes | [USGS GeoJSON feeds](https://earthquake.usgs.gov/earthquakes/feed/v1.0/geojson.php) | 2 min | Public domain, credit USGS | |
| Storms, fires, volcanoes | [NASA EONET v3](https://eonet.gsfc.nasa.gov/docs/v3) | 30 min | Credit NASA EONET | Repeats an event for each position |
| Disaster alerts | [GDACS](https://www.gdacs.org/) | 10 min | [Terms](https://www.gdacs.org/About/termofuse.aspx): automatic, not reviewed, not a replacement for official warnings | |
| Recorded conflict | [UCDP Candidate Events](https://ucdp.uu.se/downloads/) | 12 h | CC BY 4.0. Cite UCDP and its publications | Monthly, about a month behind |
| Reported fighting, news | [GDELT](https://www.gdeltproject.org/about.html) event files (every 15 min) and article lists | 15 min | Free for any use. Must name the GDELT Project and link to it | Read by software and often wrong. Its search API (`api.gdeltproject.org`) refused most requests, so the files on Google Cloud Storage are used. No documentation was found for the article lists: their fields were read from real files |
| Military aircraft | [adsb.lol](https://api.adsb.lol/docs) | 5 min | ODbL, with attribution | 500 requests a day per IP address, then 429. Cloudflare's addresses are shared, so this may run out |
| Ships | [Fintraffic marine](https://www.digitraffic.fi/en/marine-traffic/) | 1 min | "Source: Fintraffic / digitraffic.fi, license CC 4.0 BY" | Baltic Sea only |
| Cameras, Finland | [Fintraffic road weather cameras](https://www.digitraffic.fi/en/road-traffic/) | 1 h | Same | |
| Cameras, London | [TfL Unified API](https://api.tfl.gov.uk/), JamCam | 1 h | "Powered by TfL Open Data" | |
| Cameras, Singapore | [data.gov.sg traffic images](https://data.gov.sg/) | 1 h | Singapore Open Data Licence, credit LTA | Positions and pictures tested live |
| Nuclear plants, bases, launch sites, straits | [Wikidata](https://www.wikidata.org/) | `npm run map:sites` | CC0 | Anyone can edit it |
| Who holds each town | Wikipedia's war map pages, such as [Ukraine's](https://en.wikipedia.org/wiki/Module:Russo-Ukrainian_war_detailed_map) | 6 h | CC BY-SA 4.0, credit Wikipedia contributors | Loaded by the browser directly: a server that does not say who runs it gets [10 requests a minute, a browser 200](https://www.mediawiki.org/wiki/Wikimedia_APIs/Rate_limits). Edited by anyone. Some maps are months old, and the page says so. None found for DR Congo or Burkina Faso alone |
| Heat near fighting | [NASA FIRMS](https://firms.modaps.eosdis.nasa.gov/active_fire/), NOAA-20 | 1 h | Free, credit NASA FIRMS | Mostly ordinary fires. Only points within about 25 km of fighting recorded by UCDP are kept |
| People displaced | [UNHCR population data](https://api.unhcr.org/) | 24 h | Credit UNHCR | Yearly figures by country of origin |
| Satellite and city lights | [NASA GIBS](https://nasa-gibs.github.io/gibs-api-docs/) | Daily, one day behind. City lights are from 2016 | Open. "We acknowledge the use of imagery provided by services from NASA's Global Imagery Browse Services (GIBS), part of NASA's Earth Science Data and Information System (ESDIS)." | Loaded by the browser directly |
| Background map | [OpenFreeMap](https://openfreemap.org/) | | Free without limits. Credit OpenFreeMap, OpenMapTiles and OpenStreetMap, shown on the map | Loaded by the browser directly |

Camera pictures and map tiles go straight to the browser, so those services see your IP address and which area or camera you look at.

**Looked at and not used:** aisstream.io, the free worldwide ship feed, is reported to close on 31 December 2026 and takes no new sign-ups. No other free worldwide one was found. Windy webcams need a key and show ads.

| Rain radar | [RainViewer](https://www.rainviewer.com/api.html) | 10 min | Personal use, 100 requests a minute per IP address. "Weather data by RainViewer" with a link | Pictures loaded by the browser directly. Five moments of the last two hours. No radar in much of the world |
| Temperature, clouds | [Deutscher Wetterdienst map service](https://www.dwd.de/EN/service/copyright/copyright_node.html) | With the map | CC BY 4.0, credit DWD | Loaded by the browser directly. A picture can take 5 seconds |

### Looked at and not used

| Source | Why not |
|---|---|
| [DeepStateMap](https://deepstatemap.live/license-en.html) | Its data license covers only volunteers, charities and work for Ukraine's defence |
| [Institute for the Study of War](https://storymaps.arcgis.com/stories/2e746151991643e39e64780f0674f7dd) | Its map data may not be used without written consent |
| [TeleGeography submarine cables](https://www2.telegeography.com/license-geocoded-map-data) | The data is sold under a yearly license |

## Terminal sources

Checked 2026-12-31, and tested live the same day through the production build. No keys. "Not found" means the terms could not be read, so check them before using the data anywhere but this private site.

| Data | Source | Refresh | Terms and limits | Good to know |
|---|---|---|---|---|
| Currencies, crypto, metals, funds, shares, charts | [Kraken public market data](https://docs.kraken.com/api-reference/market-data/get-ticker-information) | 20 s, charts 5 min | About one request a second per IP address. Terms for showing the data: not found | Funds and shares are tokens, not the shares. `o` is the first trade after 00:00 UTC. Errors arrive inside a normal answer |
| Reference rates | [European Central Bank through Frankfurter](https://frankfurter.dev/v1/) | 1 h | Usage limits: not found | Once each working day. v2 exists; v1 stays available |
| Treasury yields | [US Treasury](https://home.treasury.gov/developer-notice-xml-changes) | 1 h | US government data | Once each working day. A new month's file starts empty |
| Weather warnings | [US National Weather Service](https://www.weather.gov/documentation/services-web-api) | 5 min | Open data, free for any purpose. The limit is not published | Needs a User-Agent. Many warnings have no outline |
| Volcanoes | [Smithsonian and USGS weekly report](https://volcano.si.edu/reports_weekly.cfm) | 6 h | Non-commercial use with credit. The full terms page refused the request | New each Thursday. Preliminary |
| Internet disruption | [IODA, Georgia Tech](https://ioda.inetintel.cc.gatech.edu/) | 10 min | Not found | Answers in about 4 seconds |
| Launches | [Launch Library 2, The Space Devs](https://thespacedevs.com/llapi) | 1 h | 15 requests an hour per IP address. Terms: not found | Cloudflare's addresses are shared, so the limit may already be used up |
| Exploited vulnerabilities | [CISA KEV](https://www.cisa.gov/known-exploited-vulnerabilities-catalog) | 1 h | The page links to a license that was not read | 1,882 entries. The newest 200 are shown |
| Outbreaks | [World Health Organization](https://www.who.int/emergencies/disease-outbreak-news) | 1 h | Terms not read in full. Only titles and links are used | The feed's own documentation was not found |
| Space weather | [NOAA SWPC](https://www.swpc.noaa.gov/) | 5 min | US government data. Its data page could not be read | |

### Weather, economies and search

Checked 2026-12-31. No keys. Tested live the same day, **except the forecast**.

| Data | Source | Refresh | Terms and limits | Good to know |
|---|---|---|---|---|
| Forecasts, city weather | [Open-Meteo](https://open-meteo.com/en/docs) | 30 min | CC BY 4.0, [non-commercial](https://open-meteo.com/en/terms). 10,000 calls a day; each city counts as one. "Weather data by Open-Meteo.com" must be a link beside the data | **Not tested live:** the build container's shared address had used up its day. Built from the documentation |
| Air quality, place names | Open-Meteo [air quality](https://open-meteo.com/en/docs/air-quality-api) and [geocoding](https://open-meteo.com/en/docs/geocoding-api) | 1 h, on search | Same | Air quality comes from a model. Names come from GeoNames |
| Economies, country facts | [World Bank](https://datahelpdesk.worldbank.org/knowledgebase/articles/889392) | 24 h | CC BY 4.0 | Yearly, so each figure shows its year |
| Commodities | [IMF primary commodity prices](https://www.imf.org/en/Research/commodity-prices) | 12 h | Credit the IMF. No bulk download | Monthly averages. The only free source found for oil and gas |
| Economic calendar | [Federal Reserve](https://www.federalreserve.gov/newsevents/calendar.htm), [BEA](https://www.bea.gov/news/schedule), [Eurostat](https://ec.europa.eu/eurostat/news/release-calendar) | 6 h | US government data; Eurostat with credit | The files behind their calendar pages, with no documentation found. The Fed's speeches are left out, because they are about people |
| US government notices | [Federal Register](https://www.federalregister.gov/developers/documentation/api/v1) | On search | US government data | Rules, sanctions and orders |
| Daily prices | Kraken, as above | 1 h | As above | Two years at most. Most share tokens began in 2025 |
| Alerts | Kraken, Open-Meteo and USGS, as above, plus the USGS list of magnitude 4.5 and more | 15 min, forecasts 1 h | As above | At most four requests a check |
| Headline archive | GDELT article lists, as above | 15 min while open | As above | Kept 90 days. Old lists stay available at GDELT |

## Buzz

Read on 2026-12-31. All work without a key or an account.

| Data | Source | Refresh | Terms and limits | Good to know |
|---|---|---|---|---|
| Trending searches | [Google Trends](https://trends.google.com/trending) RSS, one country at a time | 15 min | [Usable with a citation](https://support.google.com/trends/answer/4365538): "Data source: Google Trends". No limit published | Ten searches per country. No documentation was found for the feed's fields |
| Rising on Wikipedia | [Wikimedia Analytics API](https://doc.wikimedia.org/generated-data-platform/aqs/analytics-api/) | 1 h | CC0. Asks for a User-Agent with contact details; Darshan sends only its name, so it may be refused | One list a day, some hours late |
| Trending topics | Bluesky `app.bsky.unspecced.getTrendingTopics` | 10 min | No key. Terms for this call: not found | "Unspecced" means Bluesky may change it without notice |
| Trending topics, shared links | [Mastodon trends](https://docs.joinmastodon.org/methods/trends/) of mastodon.social | 10 min | Public by its documentation. [Rate limits](https://docs.joinmastodon.org/api/rate-limits/) per IP address | One server's view |
| Popular memes | [Imgflip API](https://imgflip.com/api), `get_memes` | 6 h | Free, no key | Order is the last 30 days; the count is all time. Pictures are not shown |
| Front page | [Hacker News Search](https://hn.algolia.com/api), by Algolia | 5 min | No key. Its page could not be read without a browser, so limits were not confirmed | The official API needs 31 requests for the same list |
| Most searched coins | [CoinGecko keyless API](https://docs.coingecko.com/docs/keyless-public-api) | 15 min | Meant for testing and small projects. Shared limits by address. Credit "Powered by CoinGecko" | May be refused on Cloudflare. A free key would raise the limit |
| Is a topic a person? | Wikipedia categories | 6 h | CC BY-SA 4.0 | Asked by the browser directly, like the war maps |

### What articles are about (Wikipedia)

Checked 2027-01-01. The short description comes from the page property `wikibase-shortdesc` ([API help](https://en.wikipedia.org/w/api.php?action=help&modules=query%2Bpageprops)). The simpler `prop=description` is marked unstable, and the TextExtracts page asks that nothing new be built on it. CC BY-SA 4.0. Asked by the browser. Darshan's own request was not tested live, because Wikipedia limits the build container; the answer's shape was checked separately.

### Short videos (YouTube, optional key)

Checked 2027-01-01. `search.list` ([documentation](https://developers.google.com/youtube/v3/docs/search/list), [quota](https://developers.google.com/youtube/v3/determine_quota_cost)): 100 searches a day, separate from the rest. Refreshes every 3 hours for each country. **Not tested with a key:** a made-up key in the `X-Goog-Api-Key` header gave 400, and none gave 403. The [rules](https://developers.google.com/youtube/terms/developer-policies) ask for a link to the terms and privacy policy, naming YouTube as the source, no new data derived from theirs, and nothing kept beyond 30 days. No page seen says whether Google asks for a payment card. The `mostPopular` chart was not used: since July 2025 it covers only music, movies and games.

**TikTok: no permitted free source.** [Its terms](https://www.tiktok.com/legal/page/row/terms-of-service/en) forbid scraping without written approval, the [Research API](https://developers.tiktok.com/products/research-api/) is for institutions, and embedding needs a video's address.

**Looked at and not used:** Know Your Meme ([its terms](https://knowyourmeme.com/terms-of-service) forbid collecting its feed in another site), Reddit (refuses requests without an account), Steam (its terms are written for holders of a key, and the list has no names of games), Lemmy pictures (posted by anyone, unfiltered). X and Instagram were not tested.

**Looked at and not used:** live share prices from exchanges (none free without a key), live oil (none found), Feodo Tracker (five entries), and the US hurricane and tsunami centers (GDACS and USGS already cover these).

**Waiting for the owner's decision:** SEC EDGAR for company accounts (every request must carry a contact email), MET Norway as a second forecast (must name the site), MeteoAlarm for Europe's weather warnings (terms not read), and Tiingo or Alpha Vantage for real share prices (a key). **Looked at and not used:** OpenCorporates (key and conditions), Yahoo Finance, Stooq and Nasdaq (no terms that allow this, or refused), and the BIS and US labor department calendars (refused or not found).

### AI answers (Mistral, optional)

Read 2026-12-31 and tested the same day with the owner's key: a structured answer in about 1 second, and a question over 60 real items in about 3. The free fallback was tested by the owner on the live site.

| What | Finding | Documentation |
|---|---|---|
| Plans | Free mode has no API use (402, code 2314). Pro, Max and Team include a monthly allowance. The pricing page lists Student with 25.50 US dollars a month of API credits, seen in search results only | [Usage and rate limits](https://docs.mistral.ai/admin/billing-usage/usage-limits), [pricing](https://mistral.ai/pricing/) |
| At the limit | 402, code 2303, when pay-as-you-go is off. When it is on, prepaid credits are used | [Error glossary](https://docs.mistral.ai/resources/error-glossary) |
| Request | `POST /v1/chat/completions`, `response_format` with a JSON schema | [Structured outputs](https://docs.mistral.ai/inference/conversations/structured-output/custom) |
| Model | `mistral-small-latest`, now Mistral Small 4. 0.15 US dollars per million tokens in, 0.60 out | [Model page](https://docs.mistral.ai/models/mistral-small-4-0-26-03) |
| Training on your data | May be on by default. The API has its own switch, under Privacy in the admin panel. Seen in search results only | [Help center](https://help.mistral.ai/en/articles/455207-can-i-opt-out-of-my-input-or-output-data-being-used-for-training) |

### AI answers (Cloudflare Workers AI)

Read 2026-12-31 from the source of Cloudflare's documentation. **Not tested live:** it needs the deployed site.

| What | Finding | Documentation |
|---|---|---|
| Free allowance | 10,000 neurons a day. On Workers Free it stops with error 3036 and does not bill. A briefing is estimated at 250 to 350 | [Pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/), [errors](https://developers.cloudflare.com/workers-ai/platform/errors/) |
| Structured answers | `response_format` with a JSON schema. The model may fail to follow it | [JSON mode](https://developers.cloudflare.com/workers-ai/features/json-mode/) |
| Data | Not kept, and not used for training | [Data usage](https://developers.cloudflare.com/workers-ai/platform/data-usage/) |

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

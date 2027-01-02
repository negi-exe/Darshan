# Decisions

Newest last. Dates are when the linked documentation was checked.

## 1. GitHub sign-in instead of Cloudflare Access (2026-12-31)

The specification asked for Cloudflare Access and for no payment card. Cloudflare's [Zero Trust setup page](https://developers.cloudflare.com/cloudflare-one/setup/) requires payment details even on the Free plan, so the two conflicted. The owner chose GitHub sign-in inside the Worker, which needs no card.

The cost is more security code here, and strangers' requests count toward the 100,000 a day, because nothing stops them before the Worker.

## 2. How sign-in works (2026-12-31)

- **State and PKCE** are kept in a 10-minute `__Host-` cookie, not in D1. Otherwise strangers could use up the daily write allowance by starting sign-ins.
- **GitHub's token** has no scope, is used once to read the user id, is then revoked, and is never stored.
- **Sessions** are 256 random bits in a `__Host-`, `HttpOnly`, `Secure`, `SameSite=Lax` cookie. D1 holds only the SHA-256, so a copy of the database cannot be used to sign in. Signing out deletes the row, so a copied cookie stops working.
- **Length** is a fixed 7 days. Extending it on use would cost a database write for ordinary reading.
- **`Lax`, not `Strict`**, because `Strict` would withhold the cookie on the redirect back from GitHub. Changes are protected by the same-origin check.
- **No sign-in library.** The flow is three requests, and a library would add more code than it saves.

## 3. The owner is a numeric GitHub user id (2026-12-31)

GitHub's documentation says never to identify people by username or email, because both can change. The specification says to record the user's email on cases. Without an extra scope GitHub may not give one, so `0005_github_sign_in` replaces `owner_email` with `owner_id`. The affected tables had never been written to; the migration undoes itself if they contain rows.

All three settings are required, even to check an existing session. If one is missing or malformed, every request gets 503. The owner's id is compared on every request, so changing `GITHUB_OWNER_ID` ends the old owner's sessions.

## 4. Every request goes through the Worker

`run_worker_first` is `true`, so static files are checked too. The cost is that they count toward the 100,000 free requests a day. Hashed files are cached in the browser for a year, so a page view after the first is a handful of requests.

## 5. The local sign-in bypass is removed at build time

The bypass is behind `import.meta.env.DEV`, which the production build replaces with `false`. The build refuses to run with a non-production `NODE_ENV`, and `scripts/check-bundle.mjs` fails if the bypass is still in the output. When it does exist, it works only on localhost with `DEV_USER_ID` set.

## 6. Settings are secrets, not variables

`GITHUB_CLIENT_ID` and `GITHUB_OWNER_ID` are not sensitive like `GITHUB_CLIENT_SECRET`, but storing all three with `wrangler secret put` keeps the owner's identity out of the repository and stops a deploy from overwriting them.

## 7. Cached results have two dates

The specification asks for expired cache rows to be deleted daily, and also to be served with their age when a source fails. `fresh_until` says when to ask the source again. `delete_after` says when the clean-up may delete the row.

## 8. The database enforces the evidence rules

Triggers and checks stop edits to a saved finding, blank or invalid ratings, a 26th watchlist item, and failures cached as results. These hold even if application code has a bug. Child tables of `cases` carry no owner, so every query on them must join to `cases` and filter on `owner_id`.

`0004_case_integrity` closes two gaps found in review: `INSERT OR REPLACE` could rewrite a saved finding, and a note could point at a finding in another case. It is a new migration rather than an edit to `0001`, because local databases may already have applied `0001`.

## 9. Cloudflare's own request logs are off

Cloudflare's [invocation logs](https://developers.cloudflare.com/workers/observability/logs/workers-logs/) record the full URL, which would include search terms. They are disabled, and the Worker writes one line per API request with the route, status and duration.

## 10. Versions held back

- `@cloudflare/vite-plugin` 1.x. Version 2 reads `cloudflare.config.ts` instead of `wrangler.jsonc`, while the documented test setup uses `wrangler.jsonc`. Staying on 1.x keeps one configuration file.
- TypeScript 6.0. `typescript-eslint` supports versions below 6.1.
- `ws` is overridden to 8.23.4 because Cloudflare's development tools pin a version with known denial-of-service problems. It is not in the deployed Worker.

## 11. Only finished sections appear in the navigation

Search, cases and the rest get a navigation entry when they work. TanStack Table, Cytoscape and MapLibre will be installed in the phase that uses them.

## 12. Tables for KEV and OFAC wait

Their columns depend on the source formats, and the rule is to read each source's documentation before coding it.

## 13. Security checks use the router's path (2026-12-31)

Hono decodes the address before matching, so `/%61pi/session` reaches `/api/session`. A check that reads the raw URL would miss it. Any check that depends on the path uses `c.req.path`.

## 14. The RDAP registry list is part of the code (2026-12-31)

The specification asks for the server to be found from IANA's files, and also for a fixed list of allowed hostnames. Reading IANA's files at run time would let a downloaded file decide what Darshan contacts. `scripts/update-rdap-servers.mjs` writes them to `servers.json` instead, so every new hostname shows up in a review. The cost is that the list ages until someone runs `npm run rdap:servers`.

Registries know `example.com`, not `www.example.com`. The first version tried the shortest name and added labels, but the live test showed that Nominet has a record for `co.uk` itself, which would have been shown for every `.co.uk` name. The Public Suffix List (`tldts`) answers this properly in one request. Known gap: it does not recognise public endings below the top level that are themselves internationalized, such as `公司.cn`. The panel always names what was looked up.

## 15. RDAP keeps a short list of fields and drops everything else

Removing known personal fields would miss new ones, so only named fields are read. The raw value shown is therefore the cleaned record, not the registry's full answer.

- A domain's registrant is never kept, even when marked as an organization, because the marking is not reliable.
- An address range or AS number keeps the holder's name only when the registry marks it as an organization.
- Network names are kept as technical labels. A registry could in theory put a person's name in one.
- DNS records are shown as published. An SOA record includes the zone's contact mailbox.

Captured answers in `test/worker/fixtures/` have every contact value replaced with `PRIVATE`, and the tests fail if that word comes out.

## 16. A search never appears in an address

Lookups send the indicator in the request body. The results page keeps it after the `#`, which browsers do not send to servers, so bookmarks and the Back button still work. The page title does not include it.

## 17. How lookups fail

- A source's failure is a normal answer (HTTP 200) with its own status. HTTP errors are for bad requests and Darshan's own limit.
- An answer with parts missing says so and is not cached. "Empty" needs every part to have been answered.
- After a 429, the wait is stored in D1 per hostname (`source_limits`), so one busy registry does not block the others. `0006` moves this out of `source_health`, which has one row per source.
- Expired answers are kept for 7 more days, for when a source is down.
- Each user gets 240 requests a minute, map feeds included.
- If D1 is down, lookups still run without the cache, except for sources that need a minimum gap.

## 18. Organization is the fallback type

Text that fits no other kind and contains a letter is treated as an organization name. Something that looks like a broken indicator (`1.2.3`, `example..com`) gets an explanation instead.

## 19. The live map is the home page (2026-12-31)

The owner wanted a live world map first and the lookup tool second. The map took over phase 3 and `/`; search moved to `/search` and, since phase 4, the command line on every page. The view, time range and layers are kept after the `#` in the address, for the same reason as decision 16.

## 20. Map feeds pass through the Worker unread

Some feeds are megabytes, and parsing one would use up the 10 ms of CPU. The Worker checks who is asking, picks the address from a fixed list, applies the time limit and any 429 wait, and streams the answer on with the source address and time in headers. The browser parses it, checks every row with Zod, and enforces the size limit (24 MB, also after unpacking).

- A row that fails is skipped and the number is shown. If every row fails, the layer is unavailable, never empty.
- Answers are cached by the browser only, so D1 holds no map data.
- Layers with several parts (cameras, reports) show what arrived and name what did not.

## 21. What the map leaves out on purpose

- **Aircraft:** military only. Tracking private aircraft tracks people.
- **Ships:** working vessels only. Sailing, pleasure, fishing and unknown types can be one person's boat.
- **Cameras:** official road cameras published by the agency that runs them. No private or unsecured cameras.
- **UCDP:** headline and article text columns are not read, because they can name private people. GDELT's named actors and article authors are dropped too.
- **No scores.** A larger dot comes from the source's own measure, such as magnitude, deaths or alert level.

## 22. Reported fighting is filtered hard and labelled as unchecked

GDELT's events are read from news by software. Darshan keeps only the main event of an article, coded as force or mass violence, with an armed group as one side and a place more precise than a country. That removes most ordinary crime but not every mistake. Every item says that no person checked it.

## 23. AI briefings must cite, or they are dropped

The browser sends up to 60 titles from the map's own sources, chosen so that one busy source cannot crowd out the rest. The Worker asks Workers AI for points that each name the numbered items they rest on, and removes any point without a valid one. The page says it was written by AI and links each number to its item. A valid number shows where a point claims to come from, not that the point is right.

- A daily limit, counted in D1 before the model runs, keeps it within the free allowance. If the count fails, nothing is asked. See decision 32 for the numbers.
- Titles are untrusted text. They cannot trigger anything: the answer is shown as text, and only known item numbers become links.
- A briefing never includes a search. Asking a question does send its text: see decision 32.

## 24. The security policy was opened for the map only as far as needed

`connect-src` adds OpenFreeMap, `img-src` adds three camera hosts (London's only for its own folder), and `worker-src` is this site. MapLibre normally starts its worker from a `blob:` address; `setWorkerUrl` points it to our own file instead, so `blob:` stays blocked.

The client name sent to sources is `osint-workbench/1.0`, which says nothing about the owner or this site.

## 25. The app works like a terminal (2026-12-31)

The owner asked for something like a Bloomberg terminal, with as much free data as possible. A header on every page now holds a command line, clocks, sections and a price strip, and replaces the sidebar. The search box is the command line: an exact code (`MON`) or symbol (`NVDA`) opens its page, and anything else is looked up as before. A test keeps codes and symbols from clashing. To look up an organization whose name is also a symbol, such as Meta, add a word: "Meta Platforms".

Dark with amber is the default look, for the terminal feel. Light and "same as system" are still there. The specification's "no hacker theme" still holds: no neon, no moving ticker, nothing that is not data. Up and down always have an arrow and a sign beside the color.

## 26. Shares are shown as tokens, and say so

No free source without a key gives live exchange prices. Kraken publishes prices for tokens that follow shares and funds, around the clock. Each panel, chart and row says it is a token and not the share.

- Kraken's "open" is the first trade after 00:00 UTC, so a token traded once today has no change. It shows "1 trade", not 0.00%.
- A price of 0 means nobody has traded it yet. It counts as missing.
- Oil has no free live source, so it is absent.

## 27. Panels are described once

`monitor/panels.tsx` lists each panel's code, source, columns and loading. The monitor, the markets page and the panel's own page are all drawn from it. Every row opens to its source address, time and raw value. Panels use the same pass-through feeds as the map (decision 20).

## 28. The browser may choose from a list, never write an address

Two feeds take one value from the browser: a recent quarter-hour, and a trading pair from `shared/markets.ts`. Anything else, including an extra parameter, is refused.

## 29. How often things update

Prices every 20 seconds, ships every minute, earthquakes every 2 minutes, and the rest as fast as each source changes or allows. Updates pause while the tab is hidden and catch up when it is shown again. One tab left open all day costs about 10,000 of the 100,000 free daily requests, and each request also writes to D1, so several visible tabs all day could reach a free limit. Reaching it stops the site until the next day. It never bills.

On the map, items that appear after the page was opened are marked "New" for 15 minutes.

## 30. What the new map layers do not claim

- Weather warnings for whole counties come without an outline. They are listed, not drawn.
- An internet disruption is drawn in the middle of its country, and its details say so. Only a signal that is still low is shown, and signals under 100 units are skipped as noise.
- A headline dated in the future loses its time. Some sites date their pages wrongly.

## 31. The search box suggests, and free text searches the live data (2026-12-31)

Suggestions cover codes, symbols, company and fund names, countries, regions and map topics, in any mix ("earthquakes in Japan"), and forgive one wrong letter. They are worked out in the browser, so typing sends nothing. Enter without choosing one still opens an exact code or looks up an indicator. Anything else, which used to be "an organization" with no source to ask, now opens `/find`.

`/find` matches words against everything the map and monitor load. It uses rules, not AI: filler words are dropped, simple word forms match, and when nothing has every word it says so and shows the closest. Sources that failed are named as not searched. The text stays after the `#`, as in decision 16.

A CVE is checked against CISA's list of exploited vulnerabilities. "Not listed" says that this does not mean safe.

## 32. Mistral answers first when a key is set, Cloudflare otherwise

The owner has Mistral's Student plan, which includes a monthly API allowance. The key is optional. Without it nothing changes, and no paid service is needed.

- **Cost:** with pay-as-you-go off, Mistral refuses requests (402) once the allowance is used, and Darshan lets Cloudflare answer. The owner must keep it off: Darshan cannot check. Darshan's own limits are 100 questions a day to Mistral and 20 to Cloudflare. At Mistral's listed prices, 100 a day is about 3 US dollars a month of the allowance.
- **What is sent:** the question and up to 60 titles, only when the button is pressed. The page names the service first. Lookups of domains, addresses and hashes never go to AI.
- **What comes back:** the rules of decision 23. A question may also have no answer in the list, and the page says that.
- When Cloudflare answers in Mistral's place, the page says why, so a wrong key does not go unnoticed.

`ai.ts` makes this one request itself instead of using `sources/http.ts`, which is for reading public data without credentials.

## 33. An eye opens the site

The owner asked for it. It shows on every page load (at first once per tab; the owner asked for every refresh on 2026-12-31), a second press skips it, and people who ask for less motion go straight in. The site loads behind it, so it costs no time. The picture is drawn by code, 96 by 64 pixels, with no image file. It is decoration, so its colors do not come from the tokens.

## 34. War fronts come from Wikipedia and are estimates (2026-12-31)

The two best-known front line maps do not allow this use (see "Looked at and not used" in `SOURCES.md`), and neither do copies of them. Wikipedia's editors list who holds each town in 14 wars, under CC BY-SA.

- **The browser asks Wikipedia directly.** Wikipedia allows a server far fewer requests unless it gives contact details, which would publish the owner's. The page titles are fixed, no referrer is sent, and nothing typed is included. Wikipedia does see the owner's IP address.
- **Lines and areas are worked out by Darshan.** Each spot within 32 km of a listed town goes to its nearest town; where opposing sides meet, a line is drawn. The layer says it is an estimate. Israel, Palestine and Lebanon get no lines, because control there is mixed.
- **Allies share a side** when deciding where lines go. This simplifies some wars, above all Myanmar's.
- Towns keep Wikipedia's colors so the two maps can be compared. The Wars tab has the names and the date of the last edit, and marks maps older than 90 days as old.

## 35. More map data, and what it does not claim

- **Heat** is not proof of an attack. Most fires in the Sahel are farm fires, so only heat near recorded fighting is shown.
- **City lights are from 2016.** NASA's daily night pictures are mostly clouds and moonlight at this scale.
- **Night shading** is calculated from the time, with no source.
- The security policy now also lets the browser reach `en.wikipedia.org` and `gibs.earthdata.nasa.gov`, and nothing else new.
- **EPSS** moved forward from phase 6. It is an estimate about attacks, not a score for the owner's risk.

## 36. Charteris, the planned voice assistant

Not built. It could use what exists: the command codes, `/find#` links, `/api/lookup/:source` and `/api/briefing`. All of them need the owner's signed-in browser session, so an assistant running elsewhere needs its own way to sign in. That is a security decision for the owner.

## 37. A subject and a view (2026-12-31)

The owner asked for something just like a Bloomberg terminal, with search and weather. What makes that terminal fast is that a subject stays loaded and short codes switch the view, so that is copied: `JAPAN DES`, `NVDA GP`, `WETR ROTTERDAM`, and a row of views on each subject's page. Its name, colors and screens are not.

- Exact codes and lookups still win. `CN` and `DES` with an unknown subject count only in capitals, because they can be ordinary words.
- A country's full name opens its page. A two-letter code alone does not, because it is often a word.
- **Not possible for free:** live exchange prices, forecasts by analysts, live oil, a full news archive, and screening a whole market. The panels say so.

## 38. Outside searches run by themselves only for short names

A search of up to four words with no question mark also goes to GLEIF, Open-Meteo, NVD and the Federal Register. Anything longer, or a question, waits for a button that names them. This follows decision 32: a sentence can say what the owner is working on.

`POST /api/search/:source` carries the text in the body, so it stays out of request logs. The hosts are fixed, the answer passes through unread as in decision 20, and nothing is stored. Company searches use the lookup path instead, because people must be dropped before anything reaches the browser.

## 39. Weather

- **Open-Meteo through the Worker.** Its terms count a Worker's use by its owner, so Cloudflare's shared addresses should not run out. City weather is one request for 48 places.
- **Not a warning service.** The page says to use the national weather service for safety.
- **Degree days** are calculated by Darshan, and the page says how.
- Radar, temperature and cloud pictures go straight to the browser, so RainViewer and the DWD see the owner's IP address and the area shown. The security policy allows `tilecache.rainviewer.com` and `maps.dwd.de` for this, and nothing else new. Night shading is off over temperature, so the colors match the scale.

## 40. The watchlist and recent searches stay in the browser

Replaced in part by decision 54. They hold only a title and a link, in local storage. The server never sees them, which is why there are no alerts yet: those need the daily check planned for phase 9 and the existing table.

## 41. Comparing prices

Every line starts at the first day they all share. Colors come from a palette checked for color blindness, and each line has its own dashes. "Moving together" is the correlation of daily changes, shown only with ten days or more.

## 42. Alerts (2026-12-31)

- **A second cron trigger**, every 15 minutes at 4, 19, 34 and 49 past. The specification asks for one trigger, but an alert that runs once a day is of little use. The account's limit is five.
- **Small requests only.** All prices are two requests to Kraken, all places one to Open-Meteo, and earthquakes one 9 KB file, to stay under 10 ms of CPU.
- **A price alerts once per crossing** and is ready again when the price goes back. It can cross and return between checks without being noticed. Forecasts alert once a day for each alert, earthquakes once each.
- **A failed check is shown as failed** and changes nothing else. The last good value stays, with its age.
- **No push notifications yet.** The browser shows one while Darshan is open in a tab. Reaching a closed browser needs web push through Google, Mozilla or Apple, which would then know the browser is used with Darshan.
- Alerts are in D1, because the server must read them. This differs from the watchlist, which stays in the browser (decision 40).

## 43. The headline archive is filled by the browser

Unpacking and reading one GDELT list took 5 to 24 ms of CPU when measured, and the free plan allows 10. So the browser, which reads the list anyway, sends back the 20 to 30 headlines that pass the word filter. Hours when Darshan was closed are missing, and the page shows which. GDELT keeps old lists, so a button fetches the gaps of the last day.

- One row per quarter-hour, not per headline: about 7 KB each, 96 writes a day, some 60 MB for 90 days. The free limit is 500 MB per database.
- A search reads at most 8,640 rows. The free limit is 5 million a day.
- Only the title, link, outlet and date are kept. Authors are never read.
- Words to search for travel in the request body and are not logged.

## 44. The 16-bit look

- **Jersey 10** (Open Font License, served by this site) for titles, menus and buttons. Tables and reading text stay in IBM Plex. Pixelify Sans was tried first: its 2 looks like an 8 and its C like a G.
- Frames, raised edges and dotted shading are plain CSS with no pictures. Colors come from the eye: teal lids and an amber iris. Contrast was checked for every text color in both themes.

## 45. The logo is an eye that follows the cursor

It is at the top right, as the owner asked, and leads to the map. It looks at the mouse, or at a finger, through touch events, because pointer events stop when a finger scrolls. For people who ask for less motion it keeps still.

## 46. The Buzz page (2026-12-31)

The owner asked for memes, hype and trends. Trends are full of people's names, and Darshan does not cover people. The owner agreed to show a name as a plain topic only:

- No account names, authors or pictures are read into the page. Bluesky's `getTrends` lists the people posting, so its plainer sister `getTrendingTopics` is used.
- Nothing on the page is stored, so no name is followed over time.
- **Archive and alert links appear only when Wikipedia has an article on the topic and its categories do not point to a person.** Anything it cannot tell gets no link. Guessing "this looks like a name" would miss some.

**In several places at once** compares the lists word for word. Names are picked out of Bluesky and Mastodon sentences by their capital letters. Parts of longer names do not count, because "John" and "National" matched by chance on real data. It is a hint, not a measurement, and the page says so.

The panels reuse the monitor's, with their own group, so they are not on Monitor. The chosen country stays in the browser.

## 47. The eye has moods

The owner asked for an eye with personality, like a pet. `src/client/intro/mood.ts` decides how it feels:

| Mood | When |
|---|---|
| Excited | It is stroked: cursor or finger back and forth over it |
| Angry | It is poked four times in a row. Stroking calms it |
| Sleepy, then asleep | Nothing has happened for 45 seconds, then two minutes. Sooner from 23:00 to 05:00 |
| Surprised | It is woken up, or one of the owner's alerts goes off |

**The moods never follow the news or a lookup.** An eye that looks worried about a result would be a threat score. They are for fun only, so screen readers are not told, and with reduced motion the eye stays as it is.

## 48. Guest passes (2026-12-31)

The owner asked for a way in for people without GitHub, with "a simple id". Darshan was built for one person, so this is deliberate and narrow.

- **An id and a random code.** An id alone can be guessed by anyone who finds the site. The code has 100 random bits, which is too many to guess, so wrong tries need no counting. D1 holds only its SHA-256. It is shown once.
- **The owner makes passes on System status**, for 7, 30 or 90 days, ten at most. The ids are in the database only: this repository is public.
- **Guests get a list of allowed routes, and everything else is refused**, including routes added later. They can use pages, map feeds, markets, weather, searches and lookups. Alerts, the archive, AI, system status and passes are the owner's. AI is left out because the daily allowance is shared and the Mistral key is the owner's.
- **Their own table and their own numbers.** Guest sessions are not in `sessions`, and their ids start above any number `GITHUB_OWNER_ID` accepts, so a mistake cannot make a guest the owner.
- **Ending a pass works at once**, because the pass is checked on every request.
- **A fourth public route**, `POST /auth/guest`. It accepts only forms the browser marks as same-origin. The usual check of `Origin` cannot be used: with `Referrer-Policy: no-referrer`, browsers send `Origin: null` with a form.

What a guest could notice: lookups are cached for both, so a result's time can show that someone looked it up before. Guests also share the daily limits of the free sources.

## 49. Infrastructure sources and pivoting (2026-12-31)

- **Cert Spotter waits for crt.sh.** It allows about ten lookups an hour, so the page asks it only when crt.sh fails or gives an old answer. A source says which one it stands in for with `fallbackFor`. If crt.sh is turned off, Cert Spotter is asked like any other.
- **Certificate names are filtered to host names under the domain**, before anything is stored. Certificates for email can hold a person's name and address.
- **RIPEstat's holder is cut to the network's short name.** Small networks are often registered to a person. The RDAP panel shows an organization's name, where the record says that it is one.
- **Limits:** 200 names and 50 certificates, 100 ranges, 15 neighbours on each side. The Worker sorts before cutting, so what is left out is the oldest or least seen, and a note says how many there were. Reading the largest answer seen, 930 certificates, took 3 ms here. Filtering is in the browser.
- **Slower sources may take 15 or 20 seconds** instead of 8. Waiting costs no CPU time, and panels load separately.
- **Pivots are found in the browser**, from the text of each finding, so older cached answers get them too. Host names are linked only for sources that hold them: a CVE description that mentions node.js is not a domain. Address ranges cannot be looked up, so they are not links.
- **The trail is kept in the browser's history state**, not in the address, for the same reason that searches are.
- **A certificate is not a kind of search.** It opens in the drawer, with a link to crt.sh.
- **The drawer replaces the fold-out under each finding.** It is the browser's own dialog, which handles focus and Escape.

## 50. Cases, ratings and reports (2026-12-31)

- **`case_findings` gained a `value` column** (`0009_case_values`). Phase 1 kept only a finding’s title and raw data, but a report must show what the analyst saw.
- **The browser sends the findings it is showing.** The Worker does not keep every answer, so it cannot look them up again without asking the source twice. It checks their shape, size and address. The only person who could send something false is the owner, to their own case.
- **Every save also records how each source on the page did,** failures included. An old answer shown because the source failed counts as that failure, with a remark. A source that was never asked is not recorded.
- **Someone else’s case and a missing one get the same 404.** Every statement on a child table names the case and its owner, also inside batches. Tests try every route as another owner.
- **Nominet’s records (`.uk`) cannot be saved.** Its terms forbid copying them in any form without permission. The page says so, and the Worker refuses them too.
- **Reports carry a warning about sharing.** ARIN forbids republishing its data and RIPEstat forbids passing it on without permission. The source appendix links to each source’s terms.
- **Ratings are blank until the owner sets them,** each half on its own. Nothing suggests one.
- **Every address in a report is defanged,** not only malicious ones: Darshan does not judge which those are. Source links stay whole, because they lead to the source. JSON keeps the originals for other programs, each next to its safe form.
- **Reports are written in the browser,** so they cost no CPU time and no copy stays on the server. There is no PDF writer: the HTML report has no scripts, loads nothing and prints to PDF.
- **CSV cells that could run as a formula start with an apostrophe,** and all are quoted.
- **Limits:** 200 cases, 500 findings and 300 notes in a case, 16 KB of raw data per finding. A case is read in one request, so its size decides the CPU time. Two large domains saved whole can fill one; saving chosen findings avoids that.
- **Findings cannot be edited.** A later answer is saved as its own finding. Removing one leaves a line in the timeline with its title and value; deleting the case removes everything.

## 51. Keyed sources and source health (2027-01-01)

- **Phase 6 is skipped** at the owner’s request: company filings, and tables for KEV and the sanctions list. The live KEV list stays.
- **Only abuse.ch needs a key.** The plan said that all three do. urlscan.io’s search and GreyNoise’s community lookup answer without an account, and a GreyNoise key needs a business email. A urlscan.io key is optional and only raises the limits.
- **GreyNoise allows 25 lookups a week without an account,** by its own headers, not the 50 in the specification, which are for accounts. It runs only on a click and keeps answers for three days.
- **Limits without an account go by internet address,** and Cloudflare’s are shared, so others can use them up. The health page says so, and shows only what Darshan itself used.
- **urlscan.io is searched, never asked for a scan.** A scan visits the target and is public. The adapter has no code for it.
- **People are left out:** who reported an entry, references to their posts, and email addresses inside links, which phishing links often carry. An address hidden in another encoding, such as base64, is not recognised.
- **Guests do not see these four sources.** Their terms allow use by one person, and the limits are small.
- **Keys go only in a header.** A request with a key does not follow redirects. A value that cannot be a key, such as a stray Ctrl+V, counts as none.
- **A source says which kinds of address and hash it knows** (`forms`). A panel that cannot know an answer is not shown, so it cannot look like “nothing found”.
- **ThreatFox matches parts of words,** so Darshan drops entries about other names.
- **The health page asks no source.** It reads what was counted when they were used. Waits that Darshan imposes on itself no longer count as failures.
- **A web address in a finding is linked whole or not at all.** It used to stop at an equals sign.

## 52. Darshan explains what it shows (2027-01-01)

The owner found that pages show raw data without saying what it means.

- **The source's own words come first.** Trending searches show a headline, topics and links their description, and Wikipedia articles a few words on what they are. This needs no AI, so guests see it too.
- **AI then writes by itself:** an "In short" box on Monitor, Markets, Buzz and country pages, and a line for each trending search and topic. Every other table has an **Explain** button. The rules of decision 23 hold: every point names its rows, or it is dropped.
- **The AI is told what each table measures.** Without that, real answers called a 30-day list "today’s" and took a price for a number of searches.
- **A topic that nothing was published about gets no line.** The AI may not use what it remembers.
- **Answers are kept for two hours in the browser,** so reloading costs nothing. Only the newest of each kind is kept, so no topic is followed over time. Writing by itself stops when 10 answers are left that day, and a checkbox turns it off.
- **Lookups are never sent to an AI.** They would tell another company what is being investigated, and some sources forbid AI use. Fixed texts explain the findings (`lib/glossary.ts`).
- **People are still not described.** Wikipedia's words show only for articles that are not about a person. A headline about a public person can appear, and the AI is told to describe the event.
- **TikTok cannot be included.** Its terms forbid collecting, its research API is for institutions, and it has no public list. The Buzz page links to TikTok's own. News mentions were tried: about one headline per quarter-hour, too few for a panel.
- **YouTube publishes no list of popular Shorts and does not mark them.** With a free key, Darshan searches for the most viewed short videos tagged #shorts of the last two days and says that this is an estimate. Channel names are left out, and the list never goes to an AI, because YouTube's rules forbid deriving new data from it.

## 53. The relationship graph (2027-01-01)

- **It is built from lookups, with no new source.** Each link is a finding that names another domain, address, network, link or company, so it carries that finding's source, address, time and raw value. The answers are shared with the results page.
- **Selecting something asks the sources about it,** up to 20 things in a graph, because each costs up to ten lookups and the limit is 240 a minute. The stand-in for certificates is asked only when crt.sh fails. Sources that run only on a click stay out.
- **300 things at most.** What was left out is counted on the page. What was asked about always stays.
- **The table is the accessible version.** It can do everything the picture can. Each kind has its own shape as well as a color, and can be hidden.
- **A missing, old or partial answer is listed,** because a link that is not there could otherwise look like "no connection".
- **A link is not proof of one owner.** Shared hosting puts strangers on one address. The page says so.
- **What was expanded is kept in the browser's history,** not in the address, as with the trail. Back undoes one step.
- **Cytoscape.js 3.35.1 (MIT), 140 KB compressed,** loads only with a graph. It adds a style element, which the security policy blocks, so Darshan gives it a stand-in and keeps the one rule in `index.css`. The policy is unchanged.

## 54. The watchlist is on the server, and checked daily (2027-01-01)

Replaces decision 40 for the owner. Recent searches stay in the browser, and so does a guest's whole list.

- **Two lists.** Up to 25 domains and CVEs are checked. Up to 60 pages, such as prices and countries, are only links. The old list moves over by itself, and is deleted from the browser only once the server has it.
- **Only domains and CVEs.** The three checks say nothing about addresses, networks or companies, so those cannot be added.
- **One check a run, on a third trigger every 5 minutes.** Each run has its own 10 ms of CPU and asks for at most six things. 25 items need at most 50 checks a day; there are 288 runs. A check is put off an hour before it starts, so one that is cut off cannot block the others.
- **A failure is never a change.** It sets a reason next to the last good answer and is tried again. When one kind of DNS record fails, only the others are compared. A CISA list that arrives incomplete is refused, or an entry could seem removed.
- **Rotating addresses.** Large networks answer with a different few each time. An A, AAAA or CNAME answer counts as changed only when it holds something not seen in 30 days, or becomes empty. So an address that only drops out of a list, or comes back within 30 days, is not reported. SOA is not watched: its number changes all the time.
- **Certificates come from Cert Spotter only,** because it can list what is new since the last one read. Comparing it with crt.sh would report differences between the two. What already exists is read first, 100 a run, and is not news. Above 2,000 valid certificates the page says that the domain is too busy to watch.
- **Cert Spotter allows about ten requests an hour for an address,** and Cloudflare's are shared. A refused check waits an hour, or longer if asked.
- **CISA's list is searched as text.** It is 2 MB, and reading it all as JSON would use much of the time a run has. One reading serves every CVE.
- **Changes are kept for 90 days,** as alerts are. Email addresses in DNS records are removed before storing.
- **Migration `0010` rebuilds the unused tables of `0003`** and stops if they hold anything.

## 55. The command menu (2027-01-02)

- **`Ctrl+K` or `Cmd+K` opens it, and so does the Commands button,** because phones have no such keys. It works while typing elsewhere, and not behind the closed eye.
- **It adds what the search box cannot do:** a list of every page before typing, and actions: the theme, signing out, and copying the open search or showing it as a graph. What is typed gets the same suggestions as in the box, from the same code.
- **The first match is already chosen,** so that Enter does something. In the search box Enter still means the text itself.
- **Nothing in it deletes or changes saved data.** Those stay on their own pages, with their questions.
- **Guests are not offered the owner's pages,** there, in the search box or in Help. The server refuses them in any case.
- **The browser's own dialog** keeps the focus inside, closes on Escape and returns to where you were.

## 56. The Today page is the first page (2027-01-02)

The owner said that something was still missing. Darshan showed a lot, but not what had changed. Today answers that, at `/`. The map moved to `/map`, and old addresses with a map view still open it.

- **A button ends a visit, not time.** "I'm caught up" saves what was seen and marks the alerts and watchlist changes that were on the page as read. Opening or reloading the page changes nothing, so nothing is missed. What arrived after the page was loaded stays new.
- **It is kept on the server** (`today_looks`, one row), so phone and computer agree. It holds prices and version numbers of Wikipedia's maps, no searches. A guest's stays in their browser.
- **A part that failed keeps what was seen before,** with its own time. Its changes show up next time.
- **Wars: Darshan remembers which version of each map was seen,** and asks Wikipedia for that version again when the map was edited. So it can name the towns that changed hands without keeping 2 MB of maps. Towns that are new on a map, or gone, are not counted. The page says that a change can be a correction, and links to the edits.
- **What is followed** comes from the watchlist: prices, comparisons and up to five countries, and price alerts. Followed prices show from 0.1%, others from 5%.
- **Headlines about a country come from the archive,** which fills only while Darshan is open. The page says so. Guests have no archive, so they get the newest quarter-hour.
- **Nothing new is listed in one box,** apart from what failed or is incomplete, which is at the top.
- **The AI gets countries, wars, prices, events and headlines.** Alerts, watched domains and CVEs, cases and searches are left out, as decision 52 asks.

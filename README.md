# Darshan

A passive OSINT workbench for one analyst. It runs on one Cloudflare Worker with a D1 database. Only the owner can sign in, with GitHub, and people the owner gives a guest pass.

**Built so far (phases 1 to 5 and 7 to 10):** GitHub sign-in, a Today page with what changed since your last visit, a live world map with AI briefings, a monitor with 20 live panels, price charts and comparison, weather, country pages, a watchlist, and lookups in fourteen sources: known malware (URLhaus and ThreatFox, with a free key), past website scans (urlscan.io), internet scanners (GreyNoise), DNS, RDAP registrations, certificates (crt.sh, with Cert Spotter as its stand-in), routing (RIPEstat), open ports (Shodan InternetDB), saved pages (Wayback Machine), NVD and EPSS for CVEs, and GLEIF for companies. A relationship graph connects what they say. [SOURCES.md](SOURCES.md) has each source's terms and limits. [docs/AUDIT.md](docs/AUDIT.md) checks the app against its specification.

Every page has a command line. Press `/`, type a code or symbol and press Enter: `MON` opens the monitor, `MKT` the markets, `NVDA` or `BTC` a price chart, and `HELP` the full list. A subject and a view work in either order: `JAPAN DES` is the country page, `WETR ROTTERDAM` a forecast, `SPY QQQ BTC COMP` a comparison, `SUDAN MAP` the map. `Ctrl+K`, or `Cmd+K` on a Mac, opens a menu of every page and action. Domains and other indicators are looked up. Fund and share prices are for tokens that follow them, not exchange prices.

A pixel eye opens the site each time it loads. Press it, or press twice to skip the animation. The smaller eye at the top right follows your cursor or finger, and has moods: stroke it, poke it, or leave it alone for two minutes. The whole site has a 16-bit look; figures and long text stay in plain type so they can be read.

**Today** is the first page: what changed since you last pressed **I’m caught up**. Alerts that went off, changes to what you watch, headlines about countries you follow, prices that moved, towns that changed hands on Wikipedia’s war maps, and serious events, with a short AI summary. To follow a price or country, open its page and press **Add to watchlist**.

The map has 19 layers: who holds each town in 14 wars, heat seen by satellite near fighting, displaced people, reported fighting, recorded conflict, earthquakes, storms and fires, disaster alerts, US weather warnings, volcanoes, internet disruption, military aircraft, Baltic Sea ships, road cameras in Finland, London and Singapore, straits, nuclear plants, military bases, launch sites and upcoming launches. Pages update by themselves. Click a dot or a list entry for its source and raw value. The address keeps your view, so you can bookmark it.

Zoom in to a war to see its towns, shaded areas and front lines, or open the **Wars** tab and press **Show**. The towns come from Wikipedia’s maps, which volunteers keep up to date from news reports. Darshan estimates the lines from the nearest towns, so do not rely on them for exact positions. **Background** switches to yesterday’s satellite picture or city lights. **Weather** lays rain radar, temperature or clouds over the map.

**Alerts** watch a price, a forecast, earthquakes or words in headlines. The server checks prices and earthquakes every 15 minutes and forecasts every hour, even when the site is closed. **Archive** keeps matching headlines for 90 days and searches them. It fills while Darshan is open, and one button fetches what the last day missed.

**Buzz** shows what is popular online: trending searches in 28 countries, articles rising on Wikipedia, topics on Bluesky and Mastodon, memes, Hacker News and coins, and which topics are in several places at once. Popular does not mean true.

**Explanations.** Trending items say what they are about. Monitor, Markets, Buzz and country pages start with a short AI summary, and **Explain** does the same for one table. Every sentence has the numbers of the rows it rests on. AI can still be wrong, so open them. Untick **Write AI summaries by themselves** to get them only when you ask. Your lookups never go to an AI.

**Weather** has a 7-day forecast for any place and 48 world cities at a glance. A country’s page puts its economy, its capital’s weather and everything the live sources say about it on one screen. **Watchlist** keeps prices, countries and places at hand on every device.

**Watch for changes:** up to 25 domains and CVEs are checked once a day, also while the site is closed. Domains for DNS records and new certificates, CVEs for CISA's list of those used by attackers. The Watchlist page shows each change before and after. A source that fails is shown as failed, never as a change.

**Graph** draws what the sources connect to a search. Select something in it to ask about that too. A table below holds the same, with the source of every link.

The search box suggests as you type and forgives one wrong letter. Try `nvidia`, `earthquakes in Japan` or `what happened in Sudan today?`. Words and questions search everything the map and monitor have loaded, and short searches also ask for companies, places, recent vulnerabilities and US government notices. Start with `@`, `!`, `#` or `~` to search only one of those. On that page, **Ask the AI this** answers from the matches, with a link to every source it used.

AI answers use Cloudflare Workers AI, which is free up to a daily limit and works only on the deployed site. To use Mistral first, see [Add Mistral](#add-mistral-optional).

Domains, IP addresses, AS numbers, URLs, hashes, CVEs and organizations are recognised, including defanged ones like `example[.]com`. Hashes need the abuse.ch key, apart from SHA-256, which urlscan.io also knows.

**Cases** keep what you find. Above any result, choose a case or make one, then press **Save** next to a finding or **Save everything found**. A case keeps each finding exactly as the source gave it, and which sources failed. Add notes, tags and ratings, then export a report as Markdown, CSV, JSON, or a web page to print or turn into a PDF. Registration records from Nominet (`.uk` and about 80 other endings) cannot be saved, because it forbids copying them. ARIN and RIPEstat restrict sharing their data, so read their terms before you pass a report on.

## Run it on your computer

You need [Git](https://git-scm.com/) and [Node.js](https://nodejs.org/) 22 or later. No Cloudflare account is needed.

On Windows, type `cmd` and press Enter first if you are in PowerShell.

1. Download Darshan and what it needs:

   ```sh
   git clone https://github.com/negi-exe/Darshan.git
   cd Darshan
   npm ci
   ```

2. Copy the settings file. On Windows use `copy` in place of `cp`:

   ```sh
   cp .dev.vars.example .dev.vars
   ```

3. Open `.dev.vars` in a text editor and set `DEV_USER_ID` to any positive number.
4. Start it, then open `http://localhost:5173`:

   ```sh
   npm run dev
   ```

`npm run dev` creates a local database in `.wrangler/` and applies the migrations.

## Put it online

You need a free [Cloudflare account](https://dash.cloudflare.com/sign-up) and a free GitHub account. Neither needs a payment card. Do the first three steps of [Run it on your computer](#run-it-on-your-computer) before this.

1. **Create the database.** If asked whether to add it to your configuration file, say no. Then replace the `database_id` in `wrangler.jsonc`, which is another person’s, with the one it prints. The id is not a secret.

   ```sh
   npx wrangler login
   npx wrangler d1 create darshan
   ```

2. **Deploy.** This builds, applies the migrations and uploads.

   ```sh
   npm run deploy
   ```

   If you never used Workers before, it first asks you to choose a free `workers.dev` name. Open the address it prints. You should see "Sign-in is not set up on this deployment". That is correct: until step 4 is done, every request is refused.

3. **Register the app with GitHub.** Go to GitHub **Settings > Developer settings > OAuth Apps > New OAuth App**. It is free.

   | Field | Value |
   |---|---|
   | Application name | Darshan, or anything you don't mind being public |
   | Homepage URL | The address from step 2 |
   | Authorization callback URL | The address from step 2 followed by `/auth/callback` |

   Leave device flow and wildcard matching off. Leave **Expire user access tokens** as it is; Darshan works either way. Register, then select **Generate a new client secret** and keep the page open.

4. **Tell the Worker who to trust.** Each command asks for a value.

   ```sh
   npx wrangler secret put GITHUB_CLIENT_ID
   npx wrangler secret put GITHUB_CLIENT_SECRET
   npx wrangler secret put GITHUB_OWNER_ID
   ```

   The first is on the app's page, the second is shown once when you generate it, and the third is your numeric GitHub user id.

   Each prompt should show one `*` per character. On Windows, `Ctrl+V` can enter a single `*` instead of pasting. If that happens, type the command below, copy the value, then press Enter:

   ```sh
   powershell -command "Get-Clipboard" | npx wrangler secret put GITHUB_CLIENT_SECRET
   ```

   To find your numeric id, open `https://api.github.com/users/YOUR-USERNAME` and copy the number after `"id"`. Do not use your username: usernames can be changed and then taken by someone else.

5. **Check it.** Sign in and open System status: Sign-in should say "Protected" and Database "Up to date". Then open the address in a private window. You should get the sign-in page and nothing else.

Your GitHub account is now the key to Darshan, so turn on two-factor authentication there. A session lasts 7 days, or until you sign out. To end every session at once, run `npx wrangler d1 execute darshan --remote --command "DELETE FROM sessions"`.

| You see | Meaning |
|---|---|
| Sign-in is not set up on this deployment | One of the three secrets is missing or malformed. `npx wrangler tail` names it. |
| This GitHub account does not have access to Darshan | You signed in with another GitHub account, or `GITHUB_OWNER_ID` is not your numeric id. |
| Your sign-in could not be checked | GitHub or the database did not answer, or the client id or secret is wrong. `npx wrangler tail` says which. |
| GitHub says the `redirect_uri` is wrong | The callback URL in the GitHub app does not match this address exactly. |

## Add Mistral (optional)

You need a Mistral plan that includes API use. Free mode does not.

1. In [Mistral's admin panel](https://admin.mistral.ai/subscription), check that **pay-as-you-go is off**. Use then stops at your allowance and never bills. Under Privacy, turn off training on API data if you want.
2. Create a key at [console.mistral.ai/api-keys](https://console.mistral.ai/api-keys). Never put it in a file that Git tracks, or in a chat.
3. Give it to the Worker. It takes effect at once, with no new deploy:

   ```sh
   npx wrangler secret put MISTRAL_API_KEY
   ```

On Windows, `Ctrl+V` may save a stray character instead of the key. Copy the key and use this:

   ```sh
   powershell -command "Get-Clipboard" | npx wrangler secret put MISTRAL_API_KEY
   ```

Every answer names the service that wrote it. If Mistral fails, Cloudflare answers and the page says why. To stop using Mistral, run `npx wrangler secret delete MISTRAL_API_KEY`.

## Add abuse.ch (optional)

It turns on URLhaus and ThreatFox, which list web addresses, servers and files tied to malware.

1. Sign in at [auth.abuse.ch](https://auth.abuse.ch/), for example with GitHub, and make an Auth-Key. If it ever asks for a payment card, stop.
2. In this folder, run this and paste the key when asked:

   ```sh
   npx wrangler secret put ABUSE_CH_AUTH_KEY
   ```

On Windows, copy the key and use the command under [Add Mistral](#add-mistral-optional) with this name instead. To turn them off, run `npx wrangler secret delete ABUSE_CH_AUTH_KEY`.

urlscan.io and GreyNoise work without an account. If urlscan.io often says "rate limited", a free account there gives you limits of your own: add its key as `URLSCAN_API_KEY`.

**Source health**, linked from System status or with the code `SRCS`, shows how each source has been doing, how much of its limit Darshan used, and which keys are missing.

## Add YouTube (optional)

It adds short videos to Buzz. YouTube has no list of popular Shorts, so Darshan shows the most viewed short videos tagged #shorts from the last two days.

1. In the [Google Cloud console](https://console.cloud.google.com/), make a project and turn on **YouTube Data API v3**. Do not add billing. If it insists on a payment card, stop.
2. Under **Credentials**, make an API key and restrict it to that API.
3. In this folder, run this and paste the key:

   ```sh
   npx wrangler secret put YOUTUBE_API_KEY
   ```

## Let someone in without GitHub

1. Open **System status**, scroll to **Guest passes**, type an id for them and press **Make pass**.
2. Copy the code. It is shown only once.
3. Send them the site's address, the id and the code, privately. They type both under **Guest pass** on the sign-in page.

A guest can use the map, monitor, markets, weather, buzz and lookups. They cannot use abuse.ch, urlscan.io or GreyNoise, see your cases, alerts, archive or system status, and cannot use AI. **End pass** signs them out at once.

## Commands

| Command | Does |
|---|---|
| `npm run check` | Type-check, lint, tests, build and browser tests |
| `npm test` | Vitest. Worker tests run in the real Workers runtime with a local D1 |
| `npm run test:e2e` | Playwright against `dist/`. Run `npm run build` first, and `npx playwright install chromium` once |
| `npm run db:local`, `npm run db:remote` | Apply new migrations |
| `npm run rdap:servers` | Refresh the list of registries from IANA. Review and commit the change |
| `npm run map:sites` | Refresh the map's fixed places from Wikidata. Review and commit the change |
| `npm run deploy` | Build, migrate, upload |

Turn on **secret scanning**, **push protection** and **Dependabot alerts** in the GitHub repository's security settings. If GitHub does not offer secret scanning for your repository, the CI job still scans the full history with gitleaks.

## Adding a migration

Add the next numbered file to `migrations/` and update `LATEST_MIGRATION` in `src/shared/api.ts`. Never edit a migration that has been applied.

# Darshan

A passive OSINT workbench for one analyst. It runs on one Cloudflare Worker with a D1 database. Only the owner can sign in, with GitHub.

**Built so far (phases 1 to 4):** GitHub sign-in, a live world map with AI briefings, a monitor with 15 live panels, price charts, and search with two sources: DNS records and RDAP registration data. No cases, graph or reports yet. [SOURCES.md](SOURCES.md) has each source's terms and limits.

Every page has a command line. Press `/`, type a code or symbol and press Enter: `MON` opens the monitor, `MKT` the markets, `NVDA` or `BTC` a price chart, and `HELP` the full list. Anything else is looked up. Fund and share prices are for tokens that follow them, not exchange prices.

The map has 16 layers: reported fighting, recorded conflict, earthquakes, storms and fires, disaster alerts, US weather warnings, volcanoes, internet disruption, military aircraft, Baltic Sea ships, road cameras in Finland, London and Singapore, straits, nuclear plants, military bases, launch sites and upcoming launches. Pages update by themselves. Click a dot or a list entry for its source and raw value. The address keeps your view, so you can bookmark it.

AI briefings use Cloudflare Workers AI, which is free up to a daily limit. They work only on the deployed site, 15 times a day.

Domains, IP addresses, AS numbers, URLs, hashes, CVEs and organizations are recognised, including defanged ones like `example[.]com`. Only domains, IP addresses and AS numbers have sources so far.

## Run it on your computer

You need Node.js 22 or later. No Cloudflare account is needed.

On Windows, if PowerShell says "running scripts is disabled on this system", type `cmd` and press Enter, then run the commands there.

```sh
npm ci
cp .dev.vars.example .dev.vars    # then set DEV_USER_ID to any positive number
npm run dev                       # http://localhost:5173
```

`npm run dev` creates a local database in `.wrangler/` and applies the migrations.

## Put it online

1. **Create the database.** Copy the `database_id` it prints into `wrangler.jsonc`. The id is not a secret.

   ```sh
   npx wrangler login
   npx wrangler d1 create darshan
   ```

2. **Deploy.** This builds, applies the migrations and uploads.

   ```sh
   npm run deploy
   ```

   Open the address it prints. You should see "Sign-in is not set up on this deployment". That is correct: until step 4 is done, every request is refused.

3. **Register the app with GitHub.** Go to GitHub **Settings > Developer settings > OAuth Apps > New OAuth App**. It is free.

   | Field | Value |
   |---|---|
   | Application name | Darshan, or anything you don't mind being public |
   | Homepage URL | The address from step 2 |
   | Authorization callback URL | The address from step 2 followed by `/auth/callback` |

   Leave device flow and wildcard matching off. Leave **Expire user access tokens** as it is; Darshan works either way. Register, then select **Generate a new client secret** and keep the page open.

4. **Tell the Worker who to trust.** Each command asks for a value.

   ```sh
   npx wrangler secret put GITHUB_CLIENT_ID       # from the app's page
   npx wrangler secret put GITHUB_CLIENT_SECRET   # shown once, when you generate it
   npx wrangler secret put GITHUB_OWNER_ID        # your numeric GitHub user id
   ```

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

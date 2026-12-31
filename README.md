# Darshan

A passive OSINT workbench for one analyst. It runs on one Cloudflare Worker with a D1 database, behind Cloudflare Access.

**Built so far (phase 1):** the Worker, database schema, sign-in check, security headers, app shell and System status page. No data sources, search or cases yet.

## Before you start: the payment card question

Everything here fits Cloudflare's free plans, but Cloudflare's [Zero Trust setup page](https://developers.cloudflare.com/cloudflare-one/setup/) says you must enter payment details to finish sign-up, even on the Free plan, which it says is not charged. Access is part of Zero Trust. If you do not want to give payment details, stop here: do not deploy without a sign-in system. See decision 1 in [DECISIONS.md](DECISIONS.md).

## Run it on your computer

You need Node.js 22 or later. No Cloudflare account is needed.

```sh
npm ci
cp .dev.vars.example .dev.vars    # then set DEV_USER_EMAIL to any email address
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

3. **Turn on Access.** In the Cloudflare dashboard, go to **Workers & Pages > darshan > Access** and select **Protect this Worker behind Access**. Choose **All traffic**, pick who may sign in, and apply. Then open the application's policy in Zero Trust and limit it to your own email address.

4. **Tell the Worker who to trust.** Each command asks for a value.

   ```sh
   npx wrangler secret put OWNER_EMAIL          # the email you sign in with
   npx wrangler secret put ACCESS_TEAM_DOMAIN   # https://YOUR-TEAM.cloudflareaccess.com
   npx wrangler secret put ACCESS_AUD           # 64-character Application Audience (AUD) tag
   ```

   The AUD tag is in **Zero Trust > Access controls > Applications > your application > Edit > Additional settings**.

5. **Check it.** Sign in and open System status: Sign-in should say "Protected" and Database "Up to date". Then open the address in a private window. You should get the Access login page, not Darshan.

| You see | Meaning |
|---|---|
| Sign-in is not set up on this deployment | One of the three secrets is missing or malformed. `npx wrangler tail` names it. |
| Sign in through Cloudflare Access to use Darshan | Access is not in front of the Worker, or the AUD tag or team domain belongs to another application. |
| This account does not have access to Darshan | You signed in with an email other than `OWNER_EMAIL`. |

## Commands

| Command | Does |
|---|---|
| `npm run check` | Type-check, lint, tests, build and browser tests |
| `npm test` | Vitest. Worker tests run in the real Workers runtime with a local D1 |
| `npm run test:e2e` | Playwright against `dist/`. Run `npm run build` first, and `npx playwright install chromium` once |
| `npm run db:local`, `npm run db:remote` | Apply new migrations |
| `npm run deploy` | Build, migrate, upload |

Turn on **secret scanning**, **push protection** and **Dependabot alerts** in the GitHub repository's security settings. If GitHub does not offer secret scanning for your repository, the CI job still scans the full history with gitleaks.

## Adding a migration

Add the next numbered file to `migrations/` and update `LATEST_MIGRATION` in `src/shared/api.ts`. Never edit a migration that has been applied.

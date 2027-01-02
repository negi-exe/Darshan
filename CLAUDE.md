# Darshan

A passive OSINT workbench for one analyst, non-commercial. One Cloudflare Worker (Hono, D1, static assets) and a React app.

Read before planning work:
- `docs/HANDOFF.md`: what exists, what is untested
- `docs/SPEC.md`: the full specification
- `docs/PHASES.md`: what to build next. Do one phase at a time and stop at its end
- `docs/AUDIT.md`: the last check against the specification
- `DECISIONS.md`: why things are the way they are

## Rules that never bend

1. **Zero cost.** No paid, trial or card-required service. If something can't be done free, say so and offer the closest free version.
2. **No invented data.** No mock or sample results outside automated tests. A failed source shows as failed.
3. **Provenance on every finding:** source name, source URL, time retrieved, raw value.
4. **Passive only.** Never contact a target's own systems. Never fetch a URL the user typed. Never submit a target to a service that publishes it.
5. **No people.** Infrastructure, organizations, vulnerabilities and events only. Strip personal registrant and contact fields from RDAP before storing or showing them.
6. **Read a source's current official documentation before coding it.** If it conflicts with the spec, follow the documentation and tell me.
7. **Secrets stay on the server.** Never in client code, Git, logs, error messages or displayed URLs.
8. **"Empty" and "unavailable" never look the same.** No result does not mean safe. There is no threat score.

## Commands

| Command | Does |
|---|---|
| `npm run dev` | Local site on http://localhost:5173 with a local database. Needs `DEV_USER_ID` in `.dev.vars` |
| `npm run check` | Type-check, lint, unit tests, build, browser tests. Run at the end of every phase |
| `npm test` | Vitest only. One file: `npx vitest run test/worker/sign-in.test.ts` |
| `npm run test:e2e` | Playwright against `dist/`, so build first. Needs `npx playwright install chromium` once |
| `npm run db:local` | Apply new migrations locally |

`npm run deploy`, `npm run db:remote` and `wrangler secret put` change the live site. Ask me first.

## Code map

- `src/worker/index.ts` adds security headers to every response. `src/worker/app.ts` runs, in order: log line, the public `/auth` routes, sign-in check, same-origin check, routes, static files.
- **Never register a route or middleware above the sign-in check in `app.ts`.** The only exceptions are the four in `src/worker/auth/routes.ts`: start, callback, the guest sign-in and the sign-in page's stylesheet.
- **Guests may use only the routes listed in `guestMay` in `src/worker/auth/guest.ts`.** Every other route is the owner's, also new ones. Hide what a guest cannot use with `useOwner` from `src/client/guests/guests.tsx`. Never write a guest's id in this public repository.
- `src/worker/auth/` is the only code that knows how sign-in works. The rest of the app sees `c.var.identity`.
- `src/worker/sources/`: `run.ts` handles cache, limits and failures for every source; `http.ts` is the only way out to the internet and enforces each source's hostnames; `registry.ts` lists the sources; one folder per source.
- A source that needs a key sets `requiresKey`; `usesKey` is for one that works without. `sources/redact.ts` removes email addresses. `routes/health.ts` adds up what `store.ts` counted, for `/sources`.
- `src/worker/map/feeds.ts` lists the map's feeds. `routes/map.ts` passes them through unread; `src/client/map/parse.ts` checks and parses them in the browser. `routes/briefing.ts` checks AI answers, and `ai.ts` is the only code that calls Mistral or Workers AI.
- `src/client/monitor/panels.tsx` defines the terminal's panels, `monitor/data.ts` parses them, `lib/commands.ts` lists the command codes and reads "subject view" commands, and `src/shared/markets.ts` the instruments the Worker may ask prices for.
- `src/worker/map/search.ts` builds the address for each typed search and forecast. `routes/map.ts` serves both.
- `src/client/weather/`, `country/` (also the economy panels' parsers) and `lib/saved.ts` (recent searches and a guest's watchlist, in the browser only). `map/overlay.tsx` is the weather on the map.
- `find/places.ts` holds the search signs, `find/remote.tsx` the outside results, `find/live.ts` the loaded data that search and country pages share.
- `src/worker/jobs/check-watchlist.ts` makes one watchlist check every 5 minutes; a failure must never be saved as a change. `routes/watchlist.ts` and `src/client/watchlist/` are its API and page.
- `src/client/today/` is the first page. `data.ts` decides what is remembered and compared; `routes/today.ts` keeps it. The map is at `/map`.
- `src/client/graph/`: `build.ts` makes the graph from lookup answers, `drawing.tsx` is the only code that uses Cytoscape.
- `src/worker/jobs/check-alerts.ts` checks the alerts every 15 minutes. `routes/headlines.ts` keeps the archive that `client/components/background.tsx` fills. `client/alerts/` and `client/archive/` are their pages.
- `src/client/cases/`: `saver.tsx` saves from the results page, `report.ts` writes the exports. `src/worker/routes/cases.ts` names the case and its owner in every statement; keep it so. `mayKeep` in `src/shared/cases.ts` lists registries that forbid saving.
- `src/client/ai/explain.ts` decides what the AI is given and keeps its answers; `overview.tsx` shows them. A panel with `noAi` is never sent, and neither are lookups: `lib/glossary.ts` explains those.
- `src/client/buzz/` is the trends page. `hype.ts` compares the lists and decides which topics may be followed: never people. See decision 46.
- `src/client/components/command-menu.tsx` is the Ctrl+K menu. `isOwnerPage` in `lib/commands.ts` lists the pages guests are not offered.
- `src/client/find/suggest.ts` turns typed text into suggestions and decides what Enter does. `find/match.ts` searches the live data.
- `src/client/map/wars.ts` lists the wars and reads Wikipedia's maps; `map/fronts.ts` estimates the front lines. `src/client/intro/` is the opening eye and `components/eye-logo.tsx` the one that follows the cursor.
- `src/client/map/layers.ts` defines the map layers. `public/map/sites.json` comes from `npm run map:sites`; do not edit it by hand.
- `src/client/lib/pivots.ts` finds the indicators inside a finding and keeps the trail. `components/pivot-link.tsx` and `detail-drawer.tsx` show them.
- `src/shared/indicator.ts` recognises what was typed. The browser and the Worker both use it.
- `src/shared/api.ts` holds the Zod schemas used by both sides. The client checks every response with them.
- `src/client/lib/api.ts` is the only place the client calls `fetch`.
- `migrations/`: add the next numbered file and update `LATEST_MIGRATION` in `src/shared/api.ts`. Never edit one that has been applied.

## Conventions

- TypeScript strict. Validate anything from outside with Zod.
- Parameterized SQL only. Queries on case child tables must join `cases` and filter on `owner_id`.
- Render source content as text. Lint blocks `dangerouslySetInnerHTML` and `innerHTML`.
- Logs name the route, source, status and duration. Never the search term, URL or key.
- Every lookup column needs an index. `test/worker/schema.test.ts` checks query plans; add new queries there.
- Navigation shows only sections that work.
- Colors come from the tokens in `src/client/index.css`. Good, warn and bad are for status only, always with an icon and a word.
- Interface text: plain words, sentence case, says what happened and what to do next.

## Things that will trip you up

- Free plan: 10 ms CPU per request, 50 outbound requests, 6 at once. One source per API request. Sort and filter large results in the browser.
- The CSP allows this origin only. OpenFreeMap, NASA GIBS, Wikipedia, RainViewer, DWD and the camera hosts are the exceptions. A new library or image host that needs more means a deliberate change in `security/headers.ts` plus a browser test.
- Workers AI does not answer in local development or tests. Tests pass in a stand-in.
- `import.meta.env.DEV` is true in Vitest and false in the build. Only the browser tests exercise the production sign-in path.
- Keep `@cloudflare/vite-plugin` on 1.x and TypeScript on 6.0. See decision 10.
- `wrangler types` writes `src/worker/runtime.d.ts`, which is ignored by Git. `npm run typecheck` makes it.
- Error text from D1 or a source can quote user input. Log `error.name`, not `error.message`.

## Finishing a phase

1. Run `npm run check` and show the real output.
2. Update `README.md`, `SOURCES.md`, `DECISIONS.md`, `.dev.vars.example` and `docs/HANDOFF.md`.
3. Say which sources you tested live and which only with fixtures. Do not claim something works unless you ran it.
4. List what is unfinished.

Ask only when a decision affects cost, security or scope. Otherwise choose sensibly and record it in `DECISIONS.md`.

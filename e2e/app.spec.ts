import AxeBuilder from "@axe-core/playwright";
import { expect, test as base, type Page } from "@playwright/test";
import buzz from "../test/fixtures/buzz.json" with { type: "json" };
import fixtures from "../test/fixtures/map.json" with { type: "json" };
import monitor from "../test/fixtures/monitor.json" with { type: "json" };
import wars from "../test/fixtures/wars.json" with { type: "json" };
import { readFileSync } from "node:fs";
import { OTHER_SESSION, OWNER_LOGIN, OWNER_SESSION } from "./settings.mjs";

const COOKIE = "__Host-darshan-session";
const CAMERA = fixtures.camerasFi.features[0]?.geometry.coordinates ?? [];
const cookie = (session: string) => ({ headers: { Cookie: `${COOKIE}=${session}` } });
// Browsers accept __Host- cookies only from https addresses, except when localhost itself sets them.
const useSession = async (page: Page, session: string, { opened = true } = {}) => {
  await page.context().addCookies([{ name: COOKIE, value: session, url: "https://localhost", secure: true, httpOnly: true, sameSite: "Lax" }]);
  // Only the test about the opening screen needs to see it.
  // The others press it twice as soon as it is there, which skips it.
  if (opened) {
    await page.addInitScript(() => {
      new MutationObserver((_, watcher) => {
        const eye = document.querySelector<HTMLButtonElement>(".intro button");
        if (!eye) return;
        eye.click();
        if (eye.getAttribute("aria-label") === "Skip the opening") { eye.click(); watcher.disconnect(); }
      }).observe(document, { childList: true, subtree: true, attributes: true });
    });
  }
  await page.route("https://en.wikipedia.org/**", (route) => route.fulfill({ json: route.request().url().includes("prop=categories") ? buzz.categories : route.request().url().includes("prop=pageprops") ? { query: { pages: [{ title: "Atlantis", pageprops: { "wikibase-shortdesc": "Fictional island" } }] } } : wars, headers: { "access-control-allow-origin": "*" } }));
};

/** The price strip is on every page. Only the tests about prices need the real answer. */
const stubPrices = async (page: Page) => {
  const headers = { "x-source-url": "https://api.kraken.com/", "x-retrieved-at": new Date().toISOString() };
  await page.route("**/api/map/quotes", (route) => route.fulfill({ json: monitor.quotes, headers }));
  await page.route("**/api/map/stock-quotes", (route) => route.fulfill({ json: monitor.stockQuotes, headers }));
};

const useTheme = (page: Page, theme: "light" | "dark") => page.addInitScript((choice) => { localStorage.setItem("darshan-theme", choice); }, theme);

/** Fails the test if the browser reports an error, including anything the CSP blocks. */
const test = base.extend<{ signedIn: Page }>({
  signedIn: async ({ page }, use) => {
    const problems: string[] = [];
    page.on("console", (message) => {
      if (message.type() === "error") problems.push(message.text());
    });
    page.on("pageerror", (error) => problems.push(error.message));
    await stubPrices(page);
    await useSession(page, OWNER_SESSION);
    await use(page);
    expect(problems).toEqual([]);
  },
});

test.describe("signed out", () => {
  for (const path of ["/", "/system", "/index.html", "/theme.js", "/favicon.svg", "/api/session", "/api/system", "/api/unknown", "/auth/unknown", "/results", "/api/sources", "/api/map/quakes-week", "/map/sites.json"]) {
    test(`cannot reach ${path}`, async ({ request }) => {
      const response = await request.get(path);
      expect(response.status()).toBe(401);
      expect(await response.text()).not.toContain("<script");
    });
  }

  test("cannot fetch the app's own script files", async ({ request }) => {
    const html = await (await request.get("/", cookie(OWNER_SESSION))).text();
    const script = /src="(\/assets\/[^"]+\.js)"/.exec(html)?.[1];
    expect(script).toBeTruthy();
    expect((await request.get(script ?? "")).status()).toBe(401);
  });

  test("another signed-in person is refused", async ({ request }) => {
    expect((await request.get("/", cookie(OTHER_SESSION))).status()).toBe(403);
  });
});

/**
 * Plays GitHub's authorization page. Playwright cannot intercept the redirect to github.com,
 * so this makes the real /auth/start request and swaps only where the browser goes next.
 * The stand-in in server.mjs then checks the PKCE verifier against the challenge.
 */
async function answerAsGitHub(page: Page, answer: (sent: URLSearchParams) => Record<string, string>) {
  await page.route("**/auth/start", async (route) => {
    const response = await route.fetch({ maxRedirects: 0 });
    const target = new URL(response.headers().location ?? "");
    expect(target.origin + target.pathname).toBe("https://github.com/login/oauth/authorize");
    const next = new URL(target.searchParams.get("redirect_uri") ?? "");
    next.search = new URLSearchParams({ state: target.searchParams.get("state") ?? "", ...answer(target.searchParams) }).toString();
    await route.fulfill({ response, headers: { ...response.headers(), location: next.href } });
  });
}
const codeFor = (who: string) => (sent: URLSearchParams) => ({ code: `${who}.${sent.get("code_challenge") ?? ""}` });

test("the owner signs in with GitHub, then signs out", async ({ page }) => {
  await answerAsGitHub(page, codeFor("owner"));
  expect((await page.goto("/"))?.status()).toBe(401);
  await page.getByRole("link", { name: "Sign in with GitHub" }).click();
  await page.getByRole("button", { name: "Open Darshan" }).click();
  await page.getByRole("button", { name: "Skip the opening" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Today" })).toBeVisible();
  const session = (await page.context().cookies()).find(({ name }) => name === COOKIE);
  expect(session).toMatchObject({ httpOnly: true, secure: true, sameSite: "Lax", path: "/" });
  expect(await page.evaluate(() => document.cookie)).toBe("");

  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("link", { name: "Sign in with GitHub" })).toBeVisible();
  expect((await page.context().cookies()).map(({ name }) => name)).not.toContain(COOKIE);
  expect((await page.request.get("/api/session", cookie(session?.value ?? ""))).status()).toBe(401);
});

test("another GitHub user cannot sign in", async ({ page }) => {
  await answerAsGitHub(page, codeFor("other"));
  await page.goto("/");
  await page.getByRole("link", { name: "Sign in with GitHub" }).click();
  await expect(page.getByText("This GitHub account does not have access to Darshan.")).toBeVisible();
  expect(await page.context().cookies()).toEqual([]);
});

test("a code stolen from another attempt is refused", async ({ page }) => {
  await answerAsGitHub(page, () => ({ code: `owner.${"x".repeat(43)}` }));
  await page.goto("/");
  await page.getByRole("link", { name: "Sign in with GitHub" }).click();
  await expect(page.getByText("That sign-in attempt expired. Sign in again.")).toBeVisible();
  expect(await page.context().cookies()).toEqual([]);
});

for (const theme of ["light", "dark"] as const) {
  test(`the sign-in page is styled and accessible in the ${theme} theme`, async ({ page }) => {
    const problems: string[] = [];
    // The browser logs the page's own 401 as an error. Anything else, such as a CSP block, is a problem.
    page.on("console", (message) => {
      if (message.type() === "error" && !message.text().includes("401")) problems.push(message.text());
    });
    await page.emulateMedia({ colorScheme: theme });
    await page.goto("/");
    await expect(page.getByRole("main")).toHaveCSS("border-top-width", "1px");
    const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
    expect(violations.map((violation) => violation.id)).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
    expect(problems).toEqual([]);
    await page.screenshot({ path: `.tmp/shots/${test.info().project.name}-sign-in-${theme}.png`, fullPage: true });
  });
}

test("shows the owner and a migrated database", async ({ signedIn: page }) => {
  await page.goto("/system");
  await expect(page.getByRole("heading", { name: "System status" })).toBeVisible();
  await expect(page.getByText("Protected")).toBeVisible();
  await expect(page.getByText("Up to date")).toBeVisible();
  await expect(page.getByText("0006_source_limits.sql")).toBeVisible();
  await expect(page.getByRole("main").getByText(OWNER_LOGIN)).toBeVisible();
});

test("loads fonts from this site only", async ({ signedIn: page }) => {
  const hosts = new Set<string>();
  page.on("request", (request) => hosts.add(new URL(request.url()).host));
  await page.goto("/system");
  await expect(page.getByText("Up to date")).toBeVisible();
  expect(await page.evaluate(async () => { await document.fonts.ready; return ['Sans', 'Mono'].every((face) => [...document.fonts].some((font) => font.family.includes('IBM Plex ' + face) && font.status === 'loaded')); })).toBe(true);
  expect([...hosts]).toEqual([new URL(page.url()).host]);
});

test("remembers the chosen theme", async ({ signedIn: page }) => {
  await page.goto("/system");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.getByLabel("Theme").selectOption("light");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await expect(page.getByLabel("Theme")).toHaveValue("light");
});

for (const theme of ["light", "dark"] as const) {
  test(`has no detectable accessibility problems in the ${theme} theme`, async ({ signedIn: page }) => {
    await useTheme(page, theme);
    await page.goto("/system");
    await expect(page.getByText("Up to date")).toBeVisible();
    const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
    expect(violations.map((violation) => violation.id)).toEqual([]);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBe(0);
    await page.screenshot({ path: `.tmp/shots/${test.info().project.name}-${theme}.png`, fullPage: true });
  });
}

test("says so when the session has ended, and does not pretend the data is empty", async ({ page }) => {
  await useSession(page, OWNER_SESSION);
  await page.route("**/api/**", (route) => route.fulfill({ status: 401, json: { error: { code: "signed_out", message: "x", requestId: "r" } } }));
  await page.goto("/system");
  await expect(page.getByRole("alert")).toContainText("Your session has ended");
  await expect(page.getByRole("button", { name: "Reload to sign in" })).toBeVisible();
  await page.screenshot({ path: `.tmp/shots/${test.info().project.name}-signed-out.png`, fullPage: true });
});

test("an unknown address gets a real answer", async ({ signedIn: page }) => {
  await page.goto("/no-such-page");
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
});

test.describe("search", () => {
  const RETRIEVED = "2026-01-02T03:04:05.000Z";
  const finding = (title: string, value: string) => ({ title, value, sourceName: "Test source", sourceUrl: "https://source.example/q", retrievedAt: RETRIEVED, raw: { value } });
  const answer = { status: "ok", findings: [finding("A", "192.0.2.1")], retrievedAt: RETRIEVED, sourceUrl: "https://source.example/q", warnings: [], notes: [], cached: false, stale: null };
  const source = (id: string, over = {}) => ({ id, name: `Source ${id}`, description: "d", accepts: ["domain"], configured: true, manualOnly: false, termsUrl: "https://source.example/", linksOpen: true, ...over });
  const panel = (page: Page, id: string) => page.getByRole("region", { name: `Source ${id}` });
  /** Replaces our own API's answers, to reach states a real source rarely shows. */
  const serve = async (page: Page, sources: Record<string, object>, over: Record<string, object> = {}) => {
    await page.route("**/api/sources", (route) => route.fulfill({ json: { sources: Object.keys(sources).map((id) => source(id, over[id])) } }));
    await page.route("**/api/lookup/*", (route) => route.fulfill({ json: sources[new URL(route.request().url()).pathname.split("/").at(-1) ?? ""] ?? {} }));
  };

  test("finds DNS records through the real Worker, and keeps the search out of every address", async ({ signedIn: page }) => {
    const urls: string[] = [];
    page.on("request", (request) => urls.push(request.url()));
    await page.goto("/search");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.keyboard.press("/");
    await expect(page.getByRole("combobox", { name: "Command or search" })).toBeFocused();
    await page.keyboard.type("hxxps://found[.]e2e-target[.]com/path");
    await page.keyboard.press("Enter");
    await page.getByRole("link", { name: "found.e2e-target.com" }).click();
    const dns = page.getByRole("region", { name: "Cloudflare DNS" });
    await expect(dns.getByText("198.51.100.7", { exact: true })).toBeVisible();
    await expect(dns.getByRole("status")).toContainText("1 finding");
    await dns.getByRole("button", { name: "Details of A 198.51.100.7" }).click();
    const drawer = page.getByRole("dialog", { name: "Finding details" });
    await expect(drawer.getByText("https://cloudflare-dns.com/dns-query?name=found.e2e-target.com&type=A")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(drawer).toHaveCount(0);
    await expect(dns.getByRole("link")).toHaveCount(0);
    const rdap = page.getByRole("region", { name: "RDAP" });
    await expect(rdap.getByText("Example Registrar (IANA 292)", { exact: true })).toBeVisible();
    await expect(rdap).toContainText("registration of e2e-target.com");
    await expect(rdap.getByRole("link", { name: "Open at source" })).toHaveAttribute("rel", "noopener noreferrer");
    await expect(page.locator("body")).not.toContainText("PRIVATE");
    expect(urls.filter((url) => url.includes("e2e-target"))).toEqual([]);

    await page.goBack();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("https://found.e2e-target.com/path");
  });

  test("explains what cannot be searched, and stays put", async ({ signedIn: page }) => {
    await page.goto("/search");
    await page.getByRole("combobox", { name: "Command or search" }).fill("192.168.1.1");
    await page.getByRole("button", { name: "Go" }).click();
    await expect(page.getByRole("alert")).toContainText("reserved for a private network");
    await expect(page.getByRole("combobox", { name: "Command or search" })).toBeFocused();
    await expect(page).toHaveURL(/\/search$/);
  });

  test("shows every state in its own words", async ({ signedIn: page }) => {
    await serve(
      page,
      {
        found: answer,
        empty: { ...answer, status: "empty", findings: [] },
        partial: { ...answer, warnings: ["TXT records could not be fetched."] },
        stale: { ...answer, cached: true, stale: { status: "unavailable", message: "The source could not be reached." } },
        limited: { status: "rate_limited", message: "The source is limiting requests.", retryAt: "2030-01-01T00:00:00.000Z", sourceUrl: "https://source.example/q" },
        down: { status: "unavailable", message: "No answer within 8 seconds." },
        unset: { status: "not_configured", message: "This source needs a free key that has not been added." },
        manual: answer,
        hidden: answer,
        other: answer,
      },
      { manual: { manualOnly: true }, hidden: { configured: false }, other: { accepts: ["ip"] } },
    );
    await page.goto("/results#example.com");
    const expected = { found: "1 finding", empty: "Nothing found", partial: "Partial answer", stale: "Old answer", limited: "Rate limited", down: "Unavailable", unset: "Not set up", manual: "Not asked" };
    for (const [id, words] of Object.entries(expected)) await expect(panel(page, id).getByRole("status")).toHaveText(words);
    await expect(panel(page, "empty")).toContainText("does not mean it is safe");
    await expect(panel(page, "down")).toContainText("says nothing about the target");
    await expect(panel(page, "stale")).toContainText("may have changed");
    await expect(panel(page, "limited")).toContainText("2030");
    await expect(panel(page, "limited").getByRole("link", { name: "open it at the source" })).toBeVisible();
    await expect(page.getByRole("main").getByRole("region")).toHaveCount(9);
    await expect(page.getByText("8 sources: 3 with findings, 1 with nothing, 3 did not answer, 1 not finished.")).toBeVisible();

    for (const theme of ["light", "dark"] as const) {
      await page.getByLabel("Theme").selectOption(theme);
      const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
      expect(violations.map((violation) => violation.id)).toEqual([]);
      await page.screenshot({ path: `.tmp/shots/${test.info().project.name}-results-${theme}.png`, fullPage: true });
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
    await panel(page, "manual").getByRole("button").click();
    await expect(panel(page, "manual").getByRole("status")).toHaveText("1 finding");
  });

  test("follows a trail of indicators, and copies one", async ({ signedIn: page, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    const many = Array.from({ length: 40 }, (_, index) => finding("Name", `h${index}.example.com`));
    await serve(page, { dns: { ...answer, findings: [finding("A", "8.8.8.8"), ...many] } }, { dns: { accepts: ["domain", "ip"] } });
    await page.goto("/results#example.com");
    const dns = panel(page, "dns");
    await expect(dns.getByRole("listitem")).toHaveCount(12);
    await dns.getByLabel("Filter").fill("h39");
    await expect(dns.getByRole("listitem")).toHaveCount(1);
    await dns.getByLabel("Filter").fill("");
    await dns.getByRole("button", { name: "Show all 41" }).click();
    await expect(dns.getByRole("listitem")).toHaveCount(41);
    await dns.getByRole("button", { name: "Copy A 8.8.8.8" }).click();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("8.8.8.8");

    await dns.getByRole("button", { name: "Details of A 8.8.8.8" }).click();
    const drawer = page.getByRole("dialog", { name: "Finding details" });
    const { violations } = await new AxeBuilder({ page }).analyze();
    expect(violations.map(({ id }) => id)).toEqual([]);
    await drawer.getByRole("link", { name: "8.8.8.8", exact: true }).click();
    await expect(drawer).toHaveCount(0);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("8.8.8.8");
    await dns.getByRole("link", { name: "h3.example.com" }).click();
    const trail = page.getByRole("navigation", { name: "Trail" });
    await expect(trail.getByRole("listitem")).toHaveText(["example.com", "8.8.8.8", "h3.example.com"]);
    await trail.getByRole("link", { name: "example.com", exact: true }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("example.com");
    await expect(trail).toHaveCount(0);
  });

  test("saves findings to a case, rates one and exports it all", async ({ signedIn: page }) => {
    await serve(page, { dns: { ...answer, findings: [finding("A", "8.8.8.8"), finding("TXT", "=1+1 <img src=x>")] }, down: { status: "unavailable", message: "No answer within 8 seconds." } });
    await page.goto("/results#evil-example.com");
    await expect(panel(page, "down").getByRole("status")).toHaveText("Unavailable");
    const bar = page.getByRole("region", { name: "Save to a case" });
    await expect(page.getByRole("button", { name: "Save A 8.8.8.8" })).toHaveCount(0);
    const name = `Case ${Date.now()}`;
    await bar.getByRole("button", { name: "New case" }).click();
    await bar.getByLabel("Title").fill(name);
    await bar.getByRole("button", { name: "Make case" }).click();
    await page.getByRole("button", { name: "Save A 8.8.8.8" }).click();
    await expect(bar.getByRole("status")).toHaveText("Saved 1 finding and the status of 2 sources.");
    await bar.getByRole("button", { name: "Save everything found" }).click();
    await expect(bar.getByRole("status")).toHaveText("Saved 1 finding and the status of 2 sources. 1 was already in the case.");

    await bar.getByRole("link", { name: "Open case" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(name);
    const rating = page.getByLabel("Source reliability of A 8.8.8.8");
    await expect(rating).toHaveValue("");
    await rating.selectOption("B");
    await page.reload();
    await expect(rating).toHaveValue("B");
    await expect(page.getByLabel("Credibility of A 8.8.8.8")).toHaveValue("");
    await page.getByRole("button", { name: "Add note to A 8.8.8.8" }).click();
    await page.getByRole("form", { name: "New note on this finding" }).getByLabel("Note").fill("Seen before");
    await page.getByRole("button", { name: "Save note" }).first().click();
    await expect(page.getByText("Seen before")).toBeVisible();
    await expect(page.getByRole("region", { name: "What the sources answered" })).toContainText("No answer within 8 seconds.");
    await expect(page.getByRole("region", { name: "Timeline" })).toContainText("Saved 1 finding about evil-example.com");

    for (const theme of ["light", "dark"] as const) {
      await page.getByLabel("Theme").selectOption(theme);
      const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
      expect(violations.map(({ id, nodes }) => [id, nodes[0]?.html])).toEqual([]);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);

    const files: Record<string, string> = {};
    for (const format of ["Markdown", "Web page to print", "CSV", "JSON"]) {
      const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: format, exact: true }).click()]);
      expect(file.suggestedFilename()).toMatch(/^darshan-case-\d{4}-\d\d-\d\d\.\w+$/);
      files[format] = readFileSync(await file.path(), "utf8");
    }
    for (const format of ["Markdown", "Web page to print", "CSV"]) {
      expect(files[format], format).toContain("evil-example[.]com");
      expect(files[format], format).not.toContain("evil-example.com");
      expect(files[format], format).toContain("https://source.example/q");
    }
    expect(files["CSV"]).toContain(`"'=1+1 <img src=x>"`);
    const printed = await page.context().newPage();
    const asked: string[] = [];
    printed.on("request", (request) => asked.push(request.url()));
    await printed.setContent(files["Web page to print"] ?? "");
    await expect(printed.getByRole("heading", { name })).toBeVisible();
    await expect(printed.getByText("Source B, usually reliable; information not rated")).toBeVisible();
    expect(await printed.locator("img, script").count()).toBe(0);
    expect(asked).toEqual([]);
    await printed.close();

    await page.getByRole("button", { name: "Delete case" }).click();
    await page.getByRole("button", { name: "Yes, delete case" }).click();
    await expect(page).toHaveURL(/\/cases$/);
    await expect(page.getByRole("link", { name })).toHaveCount(0);
  });

  test("shows how each source is doing, and how to add a missing key", async ({ signedIn: page }) => {
    await page.goto("/system");
    await page.getByRole("link", { name: "See how each source is doing" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Source health");
    const card = (name: string) => page.getByRole("listitem", { name, exact: true });
    await expect(card("URLhaus")).toContainText("Needs a key");
    await expect(card("URLhaus")).toContainText("npx wrangler secret put ABUSE_CH_AUTH_KEY");
    await expect(card("URLhaus").getByRole("link")).toHaveAttribute("href", "https://auth.abuse.ch/");
    await expect(card("GreyNoise")).toContainText(/Darshan used \d of 25 in the last seven days\./);
    await expect(card("DNS")).toHaveCount(0);

    // A source without its key has no panel at all, and a small quota is used only on request.
    await page.goto("/results#71.6.135.131");
    await expect(page.getByRole("heading", { name: "GreyNoise" })).toBeVisible();
    await expect(page.getByRole("heading", { name: /URLhaus|ThreatFox/ })).toHaveCount(0);
    await page.getByRole("button", { name: "Ask GreyNoise" }).click();
    await expect(page.getByText("Shodan.io", { exact: true })).toBeVisible();
    await page.goto("/sources");
    await expect(card("GreyNoise")).toContainText(/Darshan used [1-9]/);
    await expect(card("GreyNoise")).toContainText("Answering");
  });

  test("asks a stand-in only when the main source fails", async ({ signedIn: page }) => {
    const over = { spare: { fallbackFor: "main" } };
    await serve(page, { main: answer, spare: answer }, over);
    await page.goto("/results#example.com");
    await expect(panel(page, "spare")).toContainText("was not needed");
    await expect(page.getByText("2 sources: 1 with findings, 1 not needed.")).toBeVisible();
    await serve(page, { main: { status: "unavailable", message: "Down." }, spare: answer }, over);
    await page.goto("/results#example.net");
    await page.reload();
    await expect(panel(page, "main").getByRole("status").first()).toHaveText("Unavailable");
    await expect(panel(page, "spare").getByRole("status").first()).toHaveText("1 finding");
  });

  test("a slow or broken source does not hold up the others", async ({ page }) => {
    await useSession(page, OWNER_SESSION);
    await serve(page, { fast: answer, slow: answer, broken: answer });
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route("**/api/lookup/slow", async (route) => { await held; await route.fallback(); });
    await page.route("**/api/lookup/broken", (route) => route.fulfill({ status: 500, body: "oops" }));
    await page.goto("/results#example.com");
    await expect(panel(page, "fast").getByRole("status")).toHaveText("1 finding");
    await expect(panel(page, "broken").getByRole("status")).toHaveText("Failed");
    await expect(panel(page, "slow").getByRole("status")).toHaveText("Asking…");
    release();
    await expect(panel(page, "slow").getByRole("status")).toHaveText("1 finding");
  });

  test("keeps working whichever source is turned off or down", async ({ page }) => {
    test.setTimeout(60_000);
    await useSession(page, OWNER_SESSION);
    const crashes: string[] = [];
    page.on("pageerror", (error) => crashes.push(error.message));
    const listed = (await (await page.request.get("/api/sources", cookie(OWNER_SESSION))).json()) as { sources: { id: string; name: string; accepts: string[] }[] };
    expect(listed.sources.length).toBe(14);
    const example: Record<string, string> = { domain: "example.com", ip: "9.9.9.9", cve: "CVE-2021-44228", org: "Siemens" };
    let down = "";
    let off = false;
    await page.route("**/api/sources", (route) => route.fulfill({ json: { sources: listed.sources.filter(({ id }) => !off || id !== down).map((each) => ({ ...each, configured: true, manualOnly: false, fallbackFor: undefined })) } }));
    await page.route("**/api/lookup/*", (route) => (route.request().url().endsWith(`/${down}`) ? route.fulfill({ json: { status: "unavailable", message: "No answer." } }) : route.fulfill({ json: answer })));
    for (const victim of listed.sources) {
      const type = Object.keys(example).find((each) => victim.accepts.includes(each)) ?? "";
      const others = listed.sources.filter(({ id, accepts }) => id !== victim.id && accepts.includes(type));
      down = victim.id;
      for (off of [false, true]) {
        await page.goto(`/results#${example[type] ?? ""}`);
        await page.reload();
        for (const { name } of others) await expect(page.getByRole("region", { name, exact: true }).getByRole("status").first(), `${name} without ${victim.name}`).toHaveText("1 finding");
        const own = page.getByRole("region", { name: victim.name, exact: true });
        if (off) await expect(own).toHaveCount(0);
        else await expect(own.getByRole("status").first()).toHaveText("Unavailable");
      }
    }
    expect(crashes).toEqual([]);
  });

  test("treats a source's text as text", async ({ signedIn: page }) => {
    const hostile = "<img src=x onerror=alert(1)>" + "A".repeat(600);
    await serve(page, { hostile: { ...answer, findings: [finding("TXT", hostile)] } });
    await page.goto("/results#example.com");
    await expect(panel(page, "hostile").getByText(hostile, { exact: true })).toBeVisible();
    expect(await page.locator("img[src=x]").count()).toBe(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
  });

  test("says whether a CVE is known to be exploited, without calling the rest safe", async ({ signedIn: page }) => {
    const check = page.getByRole("region", { name: "CISA exploited vulnerabilities" });
    await page.goto(`/results#${monitor.exploited.vulnerabilities[0]?.cveID}`);
    await expect(check.getByText("Used by attackers")).toBeVisible();
    await expect(check).toContainText("https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json");
    await page.goto("/results#CVE-2024-3094");
    await expect(page.getByRole("region", { name: "FIRST EPSS" }).getByText("91%", { exact: true })).toBeVisible();
    await expect(check.getByText("Not listed")).toBeVisible();
    await expect(check).toContainText("That does not mean it is safe");
  });

  test("draws a graph that grows when something in it is asked about, with the same in a table", async ({ signedIn: page }) => {
    const urls: string[] = [];
    page.on("request", (request) => urls.push(request.url()));
    await page.route("**/api/sources", (route) => route.fulfill({ json: { sources: [source("dns", { accepts: ["domain", "ip"] }), source("rdap"), source("broken")] } }));
    await page.route("**/api/lookup/*", (route) => {
      const { indicator } = route.request().postDataJSON() as { indicator: { value: string } };
      const id = new URL(route.request().url()).pathname.split("/").at(-1);
      if (id === "broken") return route.fulfill({ json: { status: "unavailable", message: "The source could not be reached." } });
      const findings = indicator.value === "debian.org" ? [finding("A", "9.9.9.9"), finding("MX", "10 mail.debian.org.")] : indicator.value === "9.9.9.9" ? [finding("Name", "dns.quad9.net")] : [];
      return route.fulfill({ json: { ...answer, status: findings.length > 0 ? "ok" : "empty", findings } });
    });
    await page.goto("/results#debian.org");
    await page.getByRole("link", { name: "Show as a graph" }).click();
    await expect(page.getByText("3 things, 2 links.")).toBeVisible();
    await expect(page.getByRole("img", { name: /^Graph of 3 things and 2 links/ })).toBeVisible();
    await expect(page.getByText(/1 answer is missing, old or partial/)).toBeVisible();
    await page.getByRole("button", { name: "Expand 9.9.9.9" }).click();
    await expect(page.getByText("4 things, 3 links.")).toBeVisible();
    await expect(page.getByRole("region", { name: "Selected" })).toContainText("9.9.9.9");
    const row = page.getByRole("row", { name: /dns\.quad9\.net/ });
    await row.getByRole("button", { name: /details of Name/ }).click();
    await expect(page.getByRole("dialog", { name: "Finding details" })).toContainText("https://source.example/q");
    await page.keyboard.press("Escape");
    await page.getByRole("checkbox", { name: /^IP address/ }).uncheck();
    await expect(page.getByRole("row", { name: /mail\.debian\.org/ })).toBeVisible();
    await page.goBack();
    await expect(page.getByText("3 things, 2 links.")).toBeVisible();
    // The picture can be used too: its middle holds the start.
    await expect(page.getByRole("button", { name: "Show all" })).toBeVisible();
    expect(urls.filter((url) => /quad9|9\.9\.9\.9/.test(url))).toEqual([]);
    const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
    expect(violations.map(({ id, nodes }) => [id, nodes[0]?.html])).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
  });

  test("watches a domain, and shows what changed before and after", async ({ signedIn: page }) => {
    // The desktop and phone tests share one list at the same time, so each has its own name and only one marks changes as read.
    const desktop = test.info().project.name === "desktop";
    const name = `changing.${desktop ? "one" : "two"}.e2e-target.com`;
    await page.goto(`/results#${name}`);
    await page.getByRole("button", { name: "Watch for changes" }).click();
    await page.getByRole("link", { name: "On your watchlist", exact: true }).click();
    const list = page.getByRole("region", { name: /^Checked daily/ });
    // The stand-in for Cert Spotter is down: that is a failure, not a change.
    await expect(list.getByText("Could not be checked").first()).toBeVisible();
    await expect(list.getByText(/This is not a change/).first()).toBeVisible();
    await list.getByRole("button", { name: `Check now ${name}` }).click();
    const change = page.getByRole("region", { name: "What changed" }).getByRole("listitem").filter({ hasText: name }).first();
    await expect(change.getByRole("rowheader", { name: "MX" })).toBeVisible();
    await expect(change.getByRole("cell")).toHaveText([/^10 mail\d+\.e2e-target\.com\.$/, /^10 mail\d+\.e2e-target\.com\.$/]);
    await page.getByLabel("Domain or CVE").fill("9.9.9.9");
    await page.getByRole("button", { name: "Watch for changes" }).click();
    await expect(page.getByRole("alert")).toHaveText("Only domains and CVEs can be checked for changes.");
    const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
    expect(violations.map(({ id, nodes }) => [id, nodes[0]?.html])).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
    if (desktop) {
      await expect(page.getByRole("link", { name: /^Watchlist ?\d+ new$/ })).toBeVisible();
      await expect(change.getByText("New", { exact: true })).toBeVisible();
      await page.getByRole("button", { name: /^Mark \d+ as read$/ }).click();
      await expect(change.getByText("New", { exact: true })).toHaveCount(0);
    }
    await page.getByRole("button", { name: `Remove ${name}` }).click();
    await expect(list).not.toContainText(name);
  });

  test("moves the old list from the browser to the server", async ({ signedIn: page }) => {
    const [title, to] = test.info().project.name === "desktop" ? ["Chad", "/country/TD"] : ["Mali", "/country/ML"];
    await page.addInitScript((link) => { if (!sessionStorage.getItem("put")) { sessionStorage.setItem("put", "1"); localStorage.setItem("darshan-watchlist", JSON.stringify([link])); } }, { title, to });
    await page.goto("/watchlist");
    await expect.poll(() => page.evaluate(() => localStorage.getItem("darshan-watchlist"))).toBe("[]");
    await page.reload();
    await page.getByRole("button", { name: `Remove ${title}` }).click();
    await expect(page.getByRole("link", { name: title, exact: true })).toHaveCount(0);
  });

  test("says when no source covers the search", async ({ signedIn: page }) => {
    await page.goto("/results#d41d8cd98f00b204e9800998ecf8427e");
    await expect(page.getByText("No source in Darshan covers this kind of search yet")).toBeVisible();
  });
});

test.describe("map", () => {
  // A small stand-in for the background map, so tests do not depend on another site.
  const tiles = (page: Page) =>
    page.route("https://tiles.openfreemap.org/**", (route) =>
      route.fulfill({ json: { version: 8, sources: {}, layers: [{ id: "background", type: "background", paint: { "background-color": "#345" } }] }, headers: { "access-control-allow-origin": "*" } }));
  const layers = (page: Page) => page.getByRole("region", { name: "Layers", exact: true });
  const reports = (page: Page) => page.getByRole("complementary", { name: "Reports" });
  const quake = /^M 6\.0 earthquake/;

  // Some feeds are down on purpose, and the browser reports each as an error. Only the CSP matters here.
  const open = async (page: Page, { hash = "", reports: withReports = false } = {}) => {
    // These are most of the page's requests, and every test shares one user's limit per minute.
    if (!withReports) await page.route("**/api/map/reports?*", (route) => route.fulfill({ status: 204 }));
    const blocked: string[] = [];
    page.on("console", (message) => {
      if (/Content Security Policy|Refused/.test(message.text())) blocked.push(message.text());
    });
    page.on("pageerror", (error) => blocked.push(error.message));
    await stubPrices(page);
    await tiles(page);
    await useSession(page, OWNER_SESSION);
    await page.goto(`/map${hash}`);
    await expect(page.getByRole("heading", { level: 1, name: "World map" })).toBeAttached();
    return blocked;
  };

  test("draws the map and shows an event with its source", async ({ page }) => {
    const blocked = await open(page);
    await expect(page.locator("canvas.maplibregl-canvas")).toBeVisible();
    await expect(page.getByRole("button", { name: "Zoom in" })).toBeVisible();
    await reports(page).getByRole("button", { name: quake }).click();
    const details = page.getByRole("region", { name: "Details" });
    await expect(details.getByRole("heading")).toBeFocused();
    await expect(details.getByRole("link", { name: "Read at the source" })).toHaveAttribute("rel", "noopener noreferrer");
    await details.getByText("Where this came from").click();
    await expect(details).toContainText("https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/2.5_week.geojson");
    await details.getByRole("button", { name: "Close" }).click();
    await expect(reports(page).getByRole("button", { name: quake })).toBeFocused();
    expect(blocked).toEqual([]);
  });

  test("opens an event by clicking its dot", async ({ page }) => {
    await open(page, { hash: "#lat=0&lon=0&zoom=2&range=7d&layers=quakes" });
    await expect(page.locator("canvas.maplibregl-canvas")).toBeVisible();
    await reports(page).getByRole("button", { name: quake }).click();
    const details = page.getByRole("region", { name: "Details" });
    await details.getByRole("button", { name: "Close" }).click();
    // Wait until the map has stopped with the event in the middle: a click on a moving map stops it.
    await expect(page).toHaveURL(/#lat=-9\.419&lon=111\.826&/);
    await expect(async () => {
      await page.locator("canvas.maplibregl-canvas").click({ timeout: 1_000 });
      await expect(details.getByRole("heading", { name: quake })).toBeVisible({ timeout: 500 });
    }).toPass();
  });

  test("says which sources failed, and does not show them as empty", async ({ page }) => {
    await open(page, { reports: true });
    await expect(layers(page).getByText("The source asked for fewer requests").or(layers(page).getByText(/can be asked again at/)).first()).toBeVisible();
    await expect(layers(page).getByText("GDELT has published nothing in the last few hours.")).toBeVisible();
    await expect(layers(page).getByRole("button", { name: /^Try again\s+with Storms, fires, volcanoes$/ })).toBeVisible();
    await expect(layers(page).getByText(/1 entry could not be read/)).toHaveCount(2);
  });

  test("keeps the view in the part of the address that is never sent", async ({ page }) => {
    await open(page);
    const urls: string[] = [];
    page.on("request", (request) => urls.push(request.url()));
    await layers(page).getByRole("checkbox", { name: "Launch sites" }).check();
    await layers(page).getByRole("checkbox", { name: "Earthquakes" }).uncheck();
    await page.getByRole("button", { name: "24 hours" }).click();
    await page.getByLabel("Go to").selectOption("Europe");
    await expect(page).toHaveURL(/#lat=51\.\d+&lon=15\.\d+&zoom=3\.40&range=24h&layers=reports,conflicts,natural,disasters,weather,volcanoes,internet,control,heat,aircraft,waterways,spaceports$/);
    await page.reload();
    await expect(layers(page).getByRole("checkbox", { name: "Launch sites" })).toBeChecked();
    await expect(layers(page).getByRole("checkbox", { name: "Earthquakes" })).not.toBeChecked();
    await expect(page.getByRole("button", { name: "24 hours" })).toHaveAttribute("aria-pressed", "true");
    expect(urls.filter((url) => url.includes("lat="))).toEqual([]);
  });

  test("shows a headline's text as text, and writes a briefing that links to its sources", async ({ page }) => {
    const sent: { items: { id: number; text: string }[] }[] = [];
    await page.route("**/api/briefing", (route) => {
      if (route.request().method() === "GET") return route.fulfill({ json: { services: ["Test AI"], youtube: false } });
      sent.push(route.request().postDataJSON() as (typeof sent)[number]);
      return route.fulfill({ json: { points: [{ text: "A strong earthquake was <b>reported</b>.", sources: [1] }], dropped: 1, service: "Test AI", note: null, model: "test-model", writtenAt: new Date().toISOString(), remainingToday: 14 } });
    });
    await open(page);
    await page.getByRole("button", { name: "News" }).click();
    await expect(reports(page).getByText("Floods <img src=x onerror=alert(1)> cut roads")).toBeVisible();
    await page.getByRole("button", { name: "AI briefing" }).click();
    await page.getByRole("button", { name: /^Write a briefing from \d+ items$/ }).click();
    const briefing = page.getByRole("article", { name: "AI briefing" });
    await expect(briefing).toContainText("Not checked by a person");
    await expect(briefing).toContainText("<b>reported</b>");
    await expect(briefing).toContainText("1 left out because they named no source");
    expect(sent[0]?.items[0]?.text).toMatch(/^USGS: M 6\.0/);
    await briefing.getByRole("button", { name: "Source 1" }).click();
    await expect(page.getByRole("region", { name: "Details" }).getByRole("heading", { name: quake })).toBeVisible();
  });

  test("shows a camera picture from its own agency", async ({ page }) => {
    await page.route("https://weathercam.digitraffic.fi/**", (route) => route.fulfill({ path: "public/favicon.svg", contentType: "image/svg+xml" }));
    const blocked = await open(page, { hash: "#lat=0&lon=0&zoom=3&layers=cameras" });
    await expect(layers(page).getByText(/Singapore is missing/)).toBeVisible();
    const [lon, lat] = CAMERA;
    await page.goto(`/map#lat=${lat}&lon=${lon}&zoom=8&layers=cameras`);
    await page.reload();
    const picture = page.getByRole("region", { name: "Details" }).getByRole("img").first();
    await expect(async () => {
      await page.locator("canvas.maplibregl-canvas").click({ timeout: 1_000 });
      await expect(picture).toBeVisible({ timeout: 500 });
    }).toPass();
    expect(await picture.getAttribute("src")).toMatch(/^https:\/\/weathercam\.digitraffic\.fi\/C\d{7}\.jpg$/);
    expect(blocked).toEqual([]);
  });

  for (const theme of ["light", "dark"] as const) {
    test(`has no detectable accessibility problems in the ${theme} theme`, async ({ page }) => {
      await useTheme(page, theme);
      await open(page);
      await expect(reports(page).getByRole("button", { name: quake })).toBeVisible();
      await reports(page).getByRole("button", { name: quake }).click();
      expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    });
  }
});

test.describe("opening screen", () => {
  test("opens when pressed, and is closed again after a refresh", async ({ page }) => {
    await stubPrices(page);
    await useSession(page, OWNER_SESSION, { opened: false });
    await page.goto("/system");
    const eye = page.getByRole("button", { name: "Open Darshan" });
    await expect(eye).toBeFocused();
    // The site is there, but nobody can reach it yet.
    await expect(page.locator("[inert] main")).toHaveCount(1);
    const { violations } = await new AxeBuilder({ page }).analyze();
    expect(violations.map(({ id }) => id)).toEqual([]);
    const look = () => page.locator(".intro canvas").evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL());
    const closed = await look();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("button", { name: "Skip the opening" })).toBeVisible();
    await expect.poll(look).not.toBe(closed);
    await expect(page.locator(".intro")).toHaveCount(0);
    await expect(page.getByRole("combobox", { name: "Command or search" })).toBeVisible();
    // Moving between pages does not close it.
    await page.getByRole("link", { name: "Help" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.locator(".intro")).toHaveCount(0);
    await page.reload();
    await expect(eye).toBeVisible();
  });

  test("goes straight in for people who want less motion", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await stubPrices(page);
    await useSession(page, OWNER_SESSION, { opened: false });
    await page.goto("/system");
    await page.getByRole("button", { name: "Open Darshan" }).click();
    await expect(page.locator(".intro")).toHaveCount(0, { timeout: 400 });
  });
});

test.describe("the logo", () => {
  const look = (page: Page) => page.locator(".eye-logo canvas").evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL());

  test("is at the top right and follows the cursor", async ({ signedIn: page }) => {
    await page.goto("/help");
    const box = await page.getByRole("link", { name: "Darshan home" }).boundingBox();
    const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
    expect((box?.x ?? 0) + (box?.width ?? 0)).toBeGreaterThan(width - 24);
    expect(box?.y).toBeLessThan(24);
    const ahead = await look(page);
    await page.mouse.move(5, 30);
    const left = await look(page);
    await page.mouse.move(width - 40, height - 5);
    const down = await look(page);
    expect(new Set([ahead, left, down]).size).toBe(3);
  });

  test("follows a finger, then looks ahead again", async ({ signedIn: page }) => {
    await page.goto("/help");
    const ahead = await look(page);
    const touch = (type: string, x: number, y: number) => page.evaluate(([name, clientX, clientY]) => {
      const finger = new Touch({ identifier: 1, target: document.body, clientX, clientY });
      document.body.dispatchEvent(new TouchEvent(name, { bubbles: true, touches: name === "touchend" ? [] : [finger], changedTouches: [finger] }));
    }, [type, x, y] as const);
    await touch("touchstart", 5, 30);
    const left = await look(page);
    await touch("touchmove", 300, 600);
    expect(new Set([ahead, left, await look(page)]).size).toBe(3);
    await touch("touchend", 300, 600);
    await expect.poll(() => look(page)).toBe(ahead);
  });

  test("has moods: happy when stroked, angry when poked, asleep when left alone", async ({ signedIn: page }) => {
    await page.clock.install();
    await page.goto("/help");
    const eye = page.locator(".eye-logo canvas");
    await expect(eye).toHaveAttribute("data-mood", "calm");
    const box = await eye.boundingBox();
    const [x, y] = [(box?.x ?? 0) + 36, (box?.y ?? 0) + 24];
    for (const side of [-15, 15, -15, 15, -15]) await page.mouse.move(x + side, y);
    await expect(eye).toHaveAttribute("data-mood", "excited");
    await eye.evaluate((element: HTMLCanvasElement) => { for (let poke = 0; poke < 4; poke++) element.click(); });
    await expect(eye).toHaveAttribute("data-mood", "angry");
    await page.clock.fastForward(200_000);
    await expect(eye).toHaveAttribute("data-mood", "asleep");
    await page.mouse.move(5, 300);
    await expect(eye).toHaveAttribute("data-mood", "surprised");
  });

  test("keeps still for people who want less motion", async ({ signedIn: page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/help");
    const ahead = await look(page);
    await page.mouse.move(5, 30);
    expect(await look(page)).toBe(ahead);
  });
});

test("sets a price alert from a chart, shows that it went off, and deletes it", async ({ signedIn: page }) => {
  await page.goto("/chart/BTC");
  await page.getByRole("link", { name: "Set an alert" }).click();
  const form = page.getByRole("form", { name: "New alert" });
  await expect(form.getByLabel("Price of")).toHaveValue("BTC");
  await form.getByRole("button", { name: "Set alert" }).click();
  await expect(form.getByText("Type a number for the alert.")).toBeVisible();
  // Every test shares one list, so the number must be its own.
  const line = String(Math.round(Math.random() * 1e6) / 1e6 + 0.000001);
  await form.getByLabel("Number").fill(line);
  await form.getByRole("button", { name: "Set alert" }).click();
  await expect(form.getByText("Alert set.")).toBeVisible();
  await expect(page.getByRole("listitem").filter({ hasText: `above ${Number(line)}` }).filter({ hasText: "Kraken" })).toHaveCount(1);
  await expect(page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: /^Alerts ?\d+ new$/ })).toBeVisible();
  await page.getByRole("button", { name: `Delete the alert: BTC rises above ${Number(line)}` }).click();
  await expect(page.getByText(`BTC rises above ${Number(line)}`, { exact: true })).toHaveCount(0);
});

test("lets a guest in with a pass, shows only what is theirs, and ends it", async ({ page, browser, baseURL }) => {
  await stubPrices(page);
  await useSession(page, OWNER_SESSION);
  const name = `guest-${Date.now().toString(36)}`;
  await page.goto("/system");
  await page.getByRole("form", { name: "New guest pass" }).getByLabel("Id").fill(name);
  await page.getByRole("button", { name: "Make pass" }).click();
  const code = await page.getByText(/^[0-9a-z]{5}(-[0-9a-z]{5}){3}$/).innerText();

  const context = await browser.newContext(baseURL ? { baseURL } : {});
  const visitor = await context.newPage();
  const problems: string[] = [];
  visitor.on("pageerror", (error) => problems.push(error.message));
  visitor.on("response", (response) => { if (response.status() === 403) problems.push(response.url()); });
  await stubPrices(visitor);
  await visitor.goto("/");
  const { violations } = await new AxeBuilder({ page: visitor }).analyze();
  expect(violations.map(({ id }) => id).filter((id) => id !== "region")).toEqual([]);
  await visitor.getByLabel("Id").fill(name);
  await visitor.getByLabel("Code").fill("00000-00000-00000-00000");
  await visitor.getByRole("button", { name: "Sign in as a guest" }).click();
  await expect(visitor.getByText("do not match a guest pass")).toBeVisible();
  await visitor.getByLabel("Id").fill(name);
  await visitor.getByLabel("Code").fill(code);
  await visitor.getByRole("button", { name: "Sign in as a guest" }).click();
  const opening = visitor.getByRole("button", { name: "Open Darshan" });
  await opening.click();
  await visitor.getByRole("button", { name: "Skip the opening" }).click();
  const menu = visitor.getByRole("navigation", { name: "Main" });
  await expect(menu.getByRole("link", { name: "Buzz" })).toBeVisible();
  for (const hidden of ["Alerts", "Archive", "Cases", "System status"]) await expect(menu.getByRole("link", { name: hidden })).toHaveCount(0);
  await expect(visitor.getByRole("button", { name: "AI briefing" })).toHaveCount(0);
  // A guest's first look starts here and stays in this browser.
  await expect(visitor.getByText("Darshan starts keeping track now")).toBeVisible();
  await expect.poll(() => visitor.evaluate(() => localStorage.getItem("darshan-look"))).toContain('"prices"');
  await expect(visitor.getByText("Alerts", { exact: true })).toHaveCount(0);
  // Nor does the command menu offer them.
  await visitor.keyboard.press("Control+k");
  const commands = visitor.getByRole("dialog", { name: "Commands" });
  await expect(commands.getByRole("option", { name: "Action Sign out" })).toBeAttached();
  await expect(commands.getByRole("option", { name: /alerts|archive|cases|status|Source health/i })).toHaveCount(0);
  await visitor.keyboard.press("Escape");
  await menu.getByRole("link", { name: "Monitor" }).click();
  await expect(visitor.getByRole("region", { name: "Crypto" })).toContainText("Bitcoin");
  expect(problems).toEqual([]);

  await page.getByRole("button", { name: `End pass for ${name}` }).click();
  await expect(page.getByRole("button", { name: `End pass for ${name}` })).toHaveCount(0);
  await visitor.reload();
  await expect(visitor.getByRole("link", { name: "Sign in with GitHub" })).toBeVisible();
  await context.close();
});

test.describe("today", () => {
  const AT = new Date(Date.now() - 2 * 86_400_000).toISOString();
  const now = new Date().toISOString();
  /** The page with something in every part. The look itself is kept here, because all tests share one owner. */
  const open = async (page: Page, path = "/") => {
    const posted: { seen: { prices?: { values: Record<string, number> }; wars?: { values: Record<string, number> } }; alertsUpTo: string | null; changesUpTo: string | null }[] = [];
    let look: object = { at: AT, seen: { prices: { at: AT, values: { BTC: 1_000 } }, wars: { at: AT, values: { "Module:Russo-Ukrainian war overview map": 11, "Module:Russo-Ukrainian war detailed map": 5 } } } };
    let read = false;
    await page.route("**/api/today", (route) => {
      if (route.request().method() === "POST") {
        const body = route.request().postDataJSON() as (typeof posted)[number];
        posted.push(body);
        look = { at: new Date().toISOString(), seen: body.seen };
        read = true;
      }
      return route.fulfill({ json: { look } });
    });
    await page.route("**/api/alerts", (route) => route.fulfill({ json: { rules: [], hits: [{ id: "h", title: "BTC rose above 900", link: "/chart/BTC", sourceName: "Kraken", sourceUrl: "https://api.kraken.com/", retrievedAt: now, raw: { price: 1 }, seen: read }], unseen: read ? 0 : 1 } }));
    await page.route("**/api/watchlist", (route) => route.fulfill({ json: {
      items: [{ id: "i", indicator: { type: "domain", value: "secret-target.com" }, checks: [{ kind: "certificates", triedAt: now, problem: "Rate limited.", facts: null, reading: false, sourceUrl: null, retrievedAt: null }] }],
      links: [{ title: "Japan", to: "/country/JP" }],
      changes: [{ id: "c", indicator: { type: "domain", value: "secret-target.com" }, kind: "dns", before: { MX: [] }, after: { MX: ["10 mail"] }, raw: {}, sourceUrl: "https://cloudflare-dns.com/", beforeAt: AT, detectedAt: now, seen: read }], unseen: read ? 0 : 1,
    } }));
    await page.route("**/api/headlines/search", (route) => route.fulfill({ json: { results: [{ title: "Troops leave base in Japan <b>today</b>", url: "https://news.example/japan", outlet: "Example News", date: now, slice: now.replace(/\D/g, "").slice(0, 14), sourceUrl: "https://storage.googleapis.com/x", retrievedAt: now }], more: false, slices: 1 } }));
    const versions: string[] = [];
    await page.route(/en\.wikipedia\.org.*revids=/, (route) => {
      versions.push(new URL(route.request().url()).searchParams.get("revids") ?? "");
      return route.fulfill({ json: JSON.parse(JSON.stringify(wars).replace('mark = mk.rus, marksize = 6', 'mark = mk.ukr, marksize = 6')) as object, headers: { "access-control-allow-origin": "*" } });
    });
    await page.goto(path);
    return { posted, versions };
  };
  const box = (page: Page, name: string) => page.getByRole("region", { name, exact: true });

  test("shows what changed since last time, and starts again when caught up", async ({ page }) => {
    const sent: { items: { text: string }[] }[] = [];
    await stubPrices(page);
    await useSession(page, OWNER_SESSION);
    await page.route("**/api/briefing", (route) => {
      if (route.request().method() === "GET") return route.fulfill({ json: { services: ["Test AI"], youtube: false } });
      sent.push(route.request().postDataJSON() as (typeof sent)[number]);
      return route.fulfill({ json: { points: [{ text: "Troops were reported leaving a base in Japan.", sources: [1] }], dropped: 0, service: "Test AI", note: null, model: "m", writtenAt: new Date().toISOString(), remainingToday: 50 } });
    });
    const { posted, versions } = await open(page);
    await expect(page.getByText(/^Since you last caught up, 2 days ago/)).toBeVisible();
    await expect(box(page, "Alerts").getByRole("link", { name: "BTC rose above 900" })).toBeVisible();
    await expect(box(page, "Watched domains and CVEs")).toContainText("secret-target.com: DNS records changed");
    await expect(box(page, "Countries you follow")).toContainText("Troops leave base in Japan <b>today</b>");
    await expect(box(page, "Price moves").getByRole("listitem").filter({ hasText: "Bitcoin" })).toContainText("1,000.00 to");
    await expect(box(page, "Wars")).toContainText("Easttown: held by Russia. Before, held by Ukraine");
    await expect(box(page, "Wars").getByRole("link", { name: /^See the edits/ })).toHaveAttribute("href", "https://en.wikipedia.org/w/index.php?diff=12&oldid=5");
    expect(versions).toEqual(["11|5"]);
    await expect(page.getByRole("list", { name: "What is missing" })).toContainText("1 of the daily checks did not fully work");
    await expect(box(page, "In short")).toContainText("Troops were reported leaving a base in Japan.");
    // What the owner looks up stays out of it.
    expect(JSON.stringify(sent)).toContain("Easttown");
    expect(JSON.stringify(sent)).not.toMatch(/secret-target|rose above/);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    for (const theme of ["light", "dark"] as const) {
      await page.getByLabel("Theme").selectOption(theme);
      expect((await new AxeBuilder({ page }).analyze()).violations.map(({ id, nodes }) => [id, nodes[0]?.html])).toEqual([]);
    }

    await page.getByRole("button", { name: "I’m caught up" }).first().click();
    await expect(page.getByText(/^Since you last caught up, just now/)).toBeVisible();
    const quiet = box(page, "Nothing new");
    await expect(quiet).toContainText("No town changed hands");
    await expect(quiet).toContainText("You have not set any.");
    await expect(quiet).toContainText("No changes found.");
    await expect(box(page, "Alerts")).toHaveCount(0);
    expect(posted).toHaveLength(1);
    expect(posted[0]).toMatchObject({ alertsUpTo: now, changesUpTo: now, seen: { wars: { values: { "Module:Russo-Ukrainian war detailed map": 12 } } } });
    expect(posted[0]?.seen.prices?.values["BTC"]).toBeGreaterThan(1_000);
  });

  test("says what failed, and keeps what was seen of it", async ({ page }) => {
    await stubPrices(page);
    await useSession(page, OWNER_SESSION);
    await page.route("**/api/map/*quotes", (route) => route.fulfill({ status: 502, json: { error: { code: "x", message: "Kraken did not answer.", requestId: "r" } } }));
    const { posted } = await open(page);
    const missing = page.getByRole("list", { name: "What is missing" });
    await expect(missing.getByRole("listitem").filter({ hasText: "Price moves" })).toContainText("Unavailable Price moves. Kraken did not answer.");
    await expect(missing.getByRole("button", { name: "Try again with Price moves" })).toBeVisible();
    await expect(box(page, "Wars")).toBeVisible();
    await page.getByRole("button", { name: "I’m caught up" }).first().click();
    await expect(box(page, "Nothing new")).toBeVisible();
    await expect(box(page, "Nothing new")).not.toContainText("Price moves");
    expect(posted[0]?.seen.prices).toEqual({ at: AT, values: { BTC: 1_000 } });
  });

  test("opens the map from an address of before", async ({ page }) => {
    await stubPrices(page);
    await useSession(page, OWNER_SESSION);
    await page.route("**/api/map/reports?*", (route) => route.fulfill({ status: 204 }));
    await page.goto("/#lat=10.000&lon=20.000&zoom=3.00&layers=quakes");
    await expect(page.getByRole("heading", { level: 1, name: "World map" })).toBeAttached();
    await expect(page).toHaveURL(/\/map#lat=10\.000&lon=20\.000&zoom=3\.00/);
  });
});

test("shows what is popular, and follows only what is not a person", async ({ page }) => {
  const blocked: string[] = [];
  page.on("pageerror", (error) => blocked.push(error.message));
  page.on("console", (message) => { if (message.text().includes("Content Security Policy")) blocked.push(message.text()); });
  await stubPrices(page);
  await useSession(page, OWNER_SESSION);
  await page.goto("/");
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Buzz" }).click();
  const hype = page.getByRole("region", { name: "In several places at once" });
  const topic = (name: string) => hype.getByRole("listitem").filter({ has: page.locator("summary", { hasText: new RegExp(`^${name} \\d`) }) });
  await expect(topic("Atlantis")).toContainText("4 places: Google, Wikipedia, Bluesky, Hacker News");
  await expect(hype).toContainText("Missing: CoinGecko.");
  await expect(page.getByRole("region", { name: "Most searched coins" }).getByText("Unavailable")).toBeVisible();
  await expect(page.getByRole("region", { name: "Rising on Wikipedia" })).toContainText("+30,000");
  await topic("Atlantis").locator("summary").first().click();
  await expect(topic("Atlantis")).toContainText("wikimedia.org/api/rest_v1/metrics/pageviews/top");
  // A person's name is only a topic.
  await expect(topic("Jane Example")).toBeVisible();
  await expect(topic("Jane Example").getByRole("link", { name: /alert|archive/ })).toHaveCount(0);

  const asked = page.waitForRequest("**/api/map/searches?country=IN");
  await page.getByLabel("Searches in").selectOption("India");
  await asked;
  await expect(page.getByRole("region", { name: "Trending searches" })).toContainText("India");
  await page.reload();
  await expect(page.getByLabel("Searches in")).toHaveValue("IN");
  await topic("Atlantis").getByRole("link", { name: "Set an alert for Atlantis" }).click();
  await expect(page.getByRole("form", { name: "New alert" })).toBeVisible();
  await expect(page.locator("input[value='Atlantis']").first()).toBeVisible();
  expect(blocked).toEqual([]);
});

test("explains what is popular by itself, keeps the answer and can be told not to", async ({ page }) => {
  const sent: { kind: string; items: { id: number; text: string }[] }[] = [];
  await stubPrices(page);
  await useSession(page, OWNER_SESSION);
  await page.route("**/api/briefing", (route) => {
    if (route.request().method() === "GET") return route.fulfill({ json: { services: ["Test AI"], youtube: false } });
    const body = route.request().postDataJSON() as (typeof sent)[number];
    sent.push(body);
    return route.fulfill({ json: { points: [{ text: body.kind === "topics" ? "A storm was reported near Atlantis." : "Atlantis is on several lists.", sources: [1] }], dropped: 0, service: "Test AI", note: null, model: "test-model", writtenAt: new Date().toISOString(), remainingToday: 50 } });
  });
  await page.goto("/buzz");
  const short = page.getByRole("region", { name: "In short" });
  await expect(short.getByRole("article")).toContainText("Atlantis is on several lists.");
  await expect(short).toContainText("Not checked by a person");
  const searches = page.getByRole("region", { name: "Trending searches" });
  await expect(searches.getByRole("row", { name: /atlantis storm/ })).toContainText("AI A storm was reported near Atlantis.");
  await expect(searches).toContainText("Lines marked AI were written by Test AI");
  await expect(page.getByRole("region", { name: "Rising on Wikipedia" })).toContainText("Fictional island");
  await short.getByRole("button", { name: "Source 1" }).click();
  await expect(short.getByRole("status").filter({ hasText: "https://" })).toBeVisible();
  // The page, the searches and the topics.
  await expect.poll(() => sent.length).toBe(3);
  const before = sent.length;
  expect(sent.some(({ kind, items }) => kind === "topics" && items[0]?.text.includes("Storm nears Atlantis"))).toBe(true);
  await searches.getByRole("button", { name: "Explain Trending searches" }).click();
  await expect(searches.getByRole("article")).toContainText("Atlantis is on several lists.");
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations.map(({ id }) => id)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);

  // Opening the page again costs nothing.
  await page.reload();
  await expect(short.getByRole("article")).toBeVisible();
  expect(sent.length).toBe(before + 1);
  await short.getByLabel("Write AI summaries by themselves").uncheck();
  await page.goto("/markets");
  await expect(short.getByRole("button", { name: "Write a summary" })).toBeEnabled();
  expect(sent.length).toBe(before + 1);
});

test("saves headlines while open, fills gaps and searches them", async ({ signedIn: page }) => {
  const saved = page.waitForResponse("**/api/headlines");
  await page.goto("/archive");
  await saved;
  await expect(page.getByText(/^\d+ headlines from .* the oldest from/)).toBeVisible();
  const results = page.getByRole("region", { name: "Archive results" });
  await expect(results.getByRole("listitem").first()).toBeVisible();
  const fill = page.getByRole("button", { name: /^Fill the last 6 hours/ });
  // The other browser may have filled them already.
  if (await fill.isVisible()) {
    await fill.click();
    await expect(page.getByText(/^Finished: (\d+) of \1/)).toBeVisible({ timeout: 20_000 });
  }
  await page.getByLabel("Words in the headline").fill("no such words at all");
  await page.getByRole("button", { name: "Search archive" }).click();
  await expect(results.getByText(/^No headline from \d+ saved quarter-hours?/)).toBeVisible();
});

test.describe("wars", () => {
  const start = async (page: Page, hash: string) => {
    await stubPrices(page);
    await page.route("**/api/map/reports?*", (route) => route.fulfill({ status: 204 }));
    await page.route("https://tiles.openfreemap.org/**", (route) => route.fulfill({ json: { version: 8, sources: {}, layers: [] }, headers: { "access-control-allow-origin": "*" } }));
    await useSession(page, OWNER_SESSION);
    await page.goto(`/map${hash}`);
  };

  test("lists each war, says which are missing, and moves the map to one", async ({ page }) => {
    await start(page, "#lat=0&lon=0&zoom=2&layers=control");
    await expect(page.getByText(/The map of Sudan, .* could not be read/)).toBeVisible();
    await page.getByRole("button", { name: "Wars", exact: true }).click();
    const reports = page.getByRole("complementary", { name: "Reports" });
    await expect(reports.getByText("1 contested")).toBeVisible();
    await expect(reports.getByText("Map last edited 2026-12-13")).toBeVisible();
    await reports.getByRole("button", { name: "Show Ukraine on the map" }).click();
    await expect(page).toHaveURL(/#lat=48\.200&lon=36\.200&zoom=5\.60/);
    const { violations } = await new AxeBuilder({ page }).analyze();
    expect(violations.map(({ id }) => id)).toEqual([]);
  });

  test("says so when Wikipedia does not answer", async ({ page }) => {
    await page.route("https://en.wikipedia.org/**", (route) => route.fulfill({ status: 429, headers: { "access-control-allow-origin": "*" } }));
    await start(page, "#layers=control");
    await page.unroute("https://en.wikipedia.org/**");
    await page.route("https://en.wikipedia.org/**", (route) => route.fulfill({ status: 429, headers: { "access-control-allow-origin": "*" } }));
    await page.reload();
    await expect(page.getByText(/Wikipedia is limiting requests/).first()).toBeVisible();
  });

  test("shows NASA's pictures behind the map, which the security policy allows", async ({ page }) => {
    const blocked: string[] = [];
    page.on("console", (message) => { if (/Content.Security.Policy/i.test(message.text())) blocked.push(message.text()); });
    const pixel = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
    await page.route("https://gibs.earthdata.nasa.gov/**", (route) => route.fulfill({ body: pixel, contentType: "image/png", headers: { "access-control-allow-origin": "*" } }));
    await start(page, "#layers=control");
    const asked = page.waitForRequest(/gibs\.earthdata\.nasa\.gov.*TrueColor/);
    await page.getByLabel("Background").selectOption("Satellite, yesterday");
    await asked;
    await expect(page).toHaveURL(/&background=satellite$/);
    await page.getByLabel("Background").selectOption("Map");
    await expect(page).not.toHaveURL(/background/);
    expect(blocked).toEqual([]);
  });
});

test.describe("weather on the map", () => {
  test("shows radar and temperature, which the security policy allows", async ({ page }) => {
    const blocked: string[] = [];
    page.on("console", (message) => { if (/Content.Security.Policy/i.test(message.text())) blocked.push(message.text()); });
    const pixel = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
    const picture = { body: pixel, contentType: "image/png", headers: { "access-control-allow-origin": "*" } };
    await page.route("https://tiles.openfreemap.org/**", (route) => route.fulfill({ json: { version: 8, sources: {}, layers: [] }, headers: { "access-control-allow-origin": "*" } }));
    await page.route("https://tilecache.rainviewer.com/**", (route) => route.fulfill(picture));
    await stubPrices(page);
    await useSession(page, OWNER_SESSION);
    const radar = page.waitForRequest(/tilecache\.rainviewer\.com\/v2\/radar\/.*\.png/);
    await page.goto("/#layers=quakes&overlay=radar");
    await radar;
    const box = page.getByRole("region", { name: "Weather on the map" });
    await expect(box.getByRole("link", { name: "Weather data by RainViewer" })).toBeVisible();
    const time = await box.getByText(/UTC$/).textContent();
    await box.getByRole("slider", { name: "Time of the picture" }).press("ArrowLeft");
    await expect(box.getByText(/UTC$/)).not.toHaveText(time ?? "");
    await page.route("https://maps.dwd.de/**", (route) => (route.request().url().includes("GetMap") ? route.fulfill({ status: 500 }) : route.fulfill(picture)));
    await page.getByRole("combobox", { name: /^Weather/ }).selectOption("Temperature");
    await expect(page).toHaveURL(/&overlay=temperature$/);
    await expect(box.getByText("Part of the picture did not load.")).toBeVisible();
    await box.getByText("Colors", { exact: true }).click();
    await expect(box.getByRole("img")).toBeVisible();
    await page.getByRole("combobox", { name: /^Weather/ }).selectOption("None");
    await expect(box).toHaveCount(0);
    expect(blocked).toEqual([]);
  });
});

test.describe("smart search", () => {
  const box = (page: Page) => page.getByRole("combobox", { name: "Command or search" });
  const start = async (page: Page, path: string) => {
    await stubPrices(page);
    await page.route("**/api/map/reports?*", (route) => route.fulfill({ status: 204 }));
    await useSession(page, OWNER_SESSION);
    await page.goto(path);
    await expect(box(page)).toBeVisible();
  };

  test("suggests as you type, by keyboard and by mouse", async ({ page }) => {
    await start(page, "/system");
    await page.keyboard.press("/");
    await page.keyboard.type("nvidia");
    await expect(page.getByRole("option", { name: "Chart Nvidia (NVDA)" })).toBeVisible();
    const { violations } = await new AxeBuilder({ page }).analyze();
    expect(violations.map(({ id }) => id)).toEqual([]);
    await page.keyboard.press("ArrowDown");
    await expect(page.getByRole("option", { name: "Chart Nvidia (NVDA)" })).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/chart\/NVDA$/);
    await box(page).fill("japan");
    await page.getByRole("option", { name: "Map Japan" }).click();
    await expect(page).toHaveURL(/#lat=3\d\.\d+&lon=13\d\.\d+&zoom=4\.50/);
  });

  test("moves a map that is already open, and keeps its layers", async ({ page }) => {
    await page.route("https://tiles.openfreemap.org/**", (route) => route.fulfill({ json: { version: 8, sources: {}, layers: [] }, headers: { "access-control-allow-origin": "*" } }));
    await start(page, "/#lat=0&lon=0&zoom=2&range=24h&layers=quakes");
    await expect(page.locator("canvas.maplibregl-canvas")).toBeVisible();
    await box(page).fill("japan");
    await page.getByRole("option", { name: "Map Japan" }).click();
    await expect(page).toHaveURL(/#lat=3\d\.\d+&lon=13\d\.\d+&zoom=4\.50&range=24h&layers=quakes$/);
    await box(page).fill("volcanoes");
    await page.getByRole("option", { name: "Map Only Volcanoes" }).click();
    await expect(page).toHaveURL(/&zoom=4\.50&range=24h&layers=volcanoes$/);
  });

  test("searches the live data, says what it could not search, and answers a question from it", async ({ page }) => {
    const sent: { question: string; items: unknown[] }[] = [];
    await page.route("**/api/briefing", (route) => {
      if (route.request().method() === "GET") return route.fulfill({ json: { services: ["Test AI"], youtube: false } });
      sent.push(route.request().postDataJSON() as (typeof sent)[number]);
      return route.fulfill({ json: { points: [{ text: "Unrest was reported.", sources: [1] }], dropped: 0, service: "Test AI", note: null, model: "test-model", writtenAt: new Date().toISOString(), remainingToday: 9 } });
    });
    const urls: string[] = [];
    page.on("request", (request) => urls.push(request.url()));
    await start(page, "/system");
    await box(page).fill("what happened at Kanlaon today?");
    await page.keyboard.press("Enter");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("what happened at Kanlaon today?");
    const matches = page.getByRole("region", { name: "Matches" });
    await expect(matches.getByText("1 found.")).toBeVisible();
    await expect(matches.getByText("Disease outbreaks.")).toBeVisible();
    await expect(matches.getByText("Not searched").first()).toBeVisible();
    expect(sent).toEqual([]);
    await page.getByRole("button", { name: "Ask the AI this" }).click();
    await page.getByRole("article", { name: "AI answer" }).getByRole("button", { name: "Source 1" }).click();
    expect(sent[0]).toMatchObject({ question: "what happened at Kanlaon today?", items: [{ id: 1 }] });
    await expect(page.getByRole("region", { name: "Details" }).getByRole("link", { name: "Show on the map" })).toBeVisible();
    expect(urls.filter((url) => /kanlaon/i.test(url))).toEqual([]);
    const { violations } = await new AxeBuilder({ page }).analyze();
    expect(violations.map(({ id }) => id)).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
  });
});

test.describe("terminal", () => {
  const panel = (page: Page, name: string) => page.getByRole("region", { name });

  test("keeps the other panels whichever feed is down", async ({ page }, info) => {
    test.skip(info.project.name === "phone", "The same code runs on both.");
    test.setTimeout(90_000);
    await useSession(page, OWNER_SESSION);
    const crashes: string[] = [];
    page.on("pageerror", (error) => crashes.push(error.message));
    const feeds = new Set<string>();
    page.on("request", (request) => { const id = /\/api\/map\/([a-z0-9-]+)/.exec(request.url())?.[1]; if (id) feeds.add(id); });
    const failing = page.getByRole("main").getByText("Unavailable", { exact: true });
    const settled = async () => { await expect(page.getByRole("heading", { level: 2 })).toHaveCount(20); await page.waitForLoadState("networkidle"); return failing.count(); };
    await page.goto("/monitor");
    const usual = await settled();
    const all = [...feeds];
    expect(all.length).toBeGreaterThan(15);
    for (const id of all) {
      const matcher = new RegExp(`/api/map/${id}(?:\\?|$)`);
      await page.route(matcher, (route) => route.fulfill({ status: 502, json: { error: { code: "x", message: "Down.", requestId: "r" } } }));
      await page.reload();
      // Prices fill five panels at once. Anything else may take one or two with it.
      expect(await settled(), id).toBeLessThanOrEqual(usual + (id.endsWith("quotes") ? 5 : 2));
      await page.unroute(matcher);
    }
    expect(crashes).toEqual([]);
  });

  test("opens every page and action from the command menu", async ({ signedIn: page }) => {
    await page.goto("/system");
    await expect(page.getByRole("heading", { name: "System status" })).toBeVisible();
    const menu = page.getByRole("dialog", { name: "Commands" });
    const option = (name: string | RegExp) => menu.getByRole("option", { name });
    await page.keyboard.press("Control+k");
    await expect(menu.getByRole("combobox")).toBeFocused();
    await expect(option("Page Your cases and reports (CASE)")).toBeAttached();
    const { violations } = await new AxeBuilder({ page }).analyze();
    expect(violations.map(({ id }) => id)).toEqual([]);

    await page.keyboard.type("light");
    await expect(option("Action Use the light theme")).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("Enter");
    await expect(menu).toHaveCount(0);
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    await expect(page.getByLabel("Theme")).toHaveValue("light");

    // Works while typing elsewhere, and closes the way it opened.
    await page.getByRole("combobox", { name: "Command or search" }).focus();
    await page.keyboard.press("Meta+k");
    await expect(menu).toBeVisible();
    await page.keyboard.press("Meta+k");
    await expect(menu).toHaveCount(0);

    await page.getByRole("button", { name: "Commands" }).click();
    await page.keyboard.type("weather");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowUp");
    await option("Page World weather and forecasts (WETR)").click();
    await expect(page).toHaveURL(/\/weather$/);
    await expect(page.getByRole("main")).toBeFocused();

    await page.keyboard.press("Control+k");
    await page.keyboard.type("found.e2e-target[.]com");
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/results#found\.e2e-target\.com$/);
    await page.keyboard.press("Control+k");
    await page.keyboard.type("graph");
    await expect(option("Here Show this search as a graph")).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/graph#found\.e2e-target\.com$/);

    await page.keyboard.press("Control+k");
    await page.keyboard.type(">zzzz");
    await expect(menu).toContainText("No command has that name");
    await page.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  });

  test("shows every panel, and says which one failed", async ({ page }) => {
    const blocked: string[] = [];
    page.on("pageerror", (error) => blocked.push(error.message));
    await useSession(page, OWNER_SESSION);
    await page.goto("/monitor");
    await expect(page.getByRole("heading", { level: 2 })).toHaveCount(20);
    await expect(panel(page, "Disease outbreaks").getByText("Unavailable")).toBeVisible();
    await expect(panel(page, "Disease outbreaks").getByRole("button", { name: /^Try again/ })).toBeVisible();
    await expect(panel(page, "Internet disruption")).toContainText("Venezuela, 60% below normal");
    await expect(panel(page, "US Treasury yields").getByRole("img")).toBeVisible();
    await expect(panel(page, "Crypto")).toContainText("Bitcoin");
    await panel(page, "Exploited vulnerabilities").getByRole("table").getByRole("button").first().click();
    await expect(panel(page, "Exploited vulnerabilities")).toContainText("https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json");
    expect(blocked).toEqual([]);
  });

  test("goes where a code or symbol says, from any page", async ({ signedIn: page }) => {
    await page.goto("/system");
    await expect(page.getByRole("heading", { name: "System status" })).toBeVisible();
    const command = async (text: string) => { await page.keyboard.press("/"); await page.keyboard.type(text); await page.keyboard.press("Enter"); };
    await command("cryp");
    await expect(page.getByRole("heading", { level: 1, name: "Crypto" })).toBeVisible();
    await command("spy");
    await expect(page.getByRole("heading", { level: 1, name: "SPY S&P 500" })).toBeVisible();
    await expect(page.getByText("It is not the share or fund itself")).toBeVisible();
    await expect(page.getByRole("img", { name: /^SPY, hourly closing price, from / })).toBeVisible();
    await page.getByRole("button", { name: "1 day" }).click();
    await expect(page.getByText("Over 1 day")).toBeVisible();
    await command("help");
    await expect(page.getByRole("heading", { level: 1, name: "Codes and symbols" })).toBeVisible();
    await page.goto("/panel/none");
    await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
  });

  test("opens a country from its name, and says what is missing", async ({ page }) => {
    // Not "signedIn": some of the sources it reads are down on purpose.
    await stubPrices(page);
    await useSession(page, OWNER_SESSION);
    await page.goto("/system");
    await expect(page.getByRole("heading", { name: "System status" })).toBeVisible();
    await page.keyboard.press("/");
    await page.keyboard.type("japan");
    await expect(page.getByRole("option", { name: /^Country Japan/ })).toBeVisible();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/country\/JP$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("JP Japan");
    await expect(page.getByRole("img", { name: /^Growth, from / })).toBeVisible();
    await expect(page.getByRole("region", { name: "Weather in Tokyo" })).toContainText("Light rain");
    await expect(page.getByRole("region", { name: "Weather in Tokyo" }).getByRole("link", { name: "Weather data by Open-Meteo.com" })).toHaveAttribute("href", "https://open-meteo.com/");
    await page.getByRole("button", { name: "Add to watchlist" }).click();
    await page.getByRole("link", { name: "Watchlist" }).click();
    await expect(page.getByRole("link", { name: "Japan", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Remove Japan" }).click();
    await expect(page.getByText("Nothing here yet.")).toBeVisible();
    await page.goto("/panel/ECO");
    await expect(panel(page, "Economic calendar")).toContainText("Gross Domestic Product");
    await expect(panel(page, "Economic calendar")).toContainText("Missing: Eurostat.");
  });

  test("finds a place's weather, and keeps its name out of every address", async ({ signedIn: page }) => {
    const urls: string[] = [];
    page.on("request", (request) => urls.push(request.url()));
    await page.goto("/system");
    await expect(page.getByRole("heading", { name: "System status" })).toBeVisible();
    await page.keyboard.press("/");
    await page.keyboard.type("wetr rotterdam");
    await page.keyboard.press("Enter");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(/^Weather: Rotterdam, South Holland/);
    await expect(page.getByText("4 °C").first()).toBeVisible();
    await page.getByLabel("Fahrenheit and miles").check();
    await expect(page.getByText("40 °F").first()).toBeVisible();
    await expect(page.getByText(/16 heating and 7 cooling degree days/)).toBeVisible();
    await page.getByLabel("Order").selectOption("Hottest");
    await expect(page.getByRole("region", { name: "World cities now" }).getByRole("row").nth(1)).toContainText("Auckland");
    expect(urls.filter((url) => /rotterdam/i.test(new URL(url).pathname + new URL(url).search))).toEqual([]);
  });

  test("compares prices, and searches one kind of thing", async ({ signedIn: page }) => {
    await page.goto("/compare#SPY,BTC");
    await expect(page.getByRole("img", { name: /^Change in percent: SPY \+/ })).toBeVisible();
    await page.getByLabel("Add one").selectOption("GLD");
    await expect(page).toHaveURL(/#SPY,BTC,GLD$/);
    await expect(page.getByRole("table", { name: "Moving together, day by day" })).toContainText("1.00");
    await page.getByRole("button", { name: "Remove Bitcoin" }).click();
    await expect(page).toHaveURL(/#SPY,GLD$/);
    await page.goto("/find#!fortinet");
    await expect(page.getByRole("region", { name: "Vulnerabilities" })).toContainText("CVE-2026-26084");
    await expect(page.getByText("is not endorsed or certified by the NVD")).toBeVisible();
    await page.getByRole("link", { name: /Companies$/ }).click();
    await expect(page.getByRole("region", { name: "GLEIF" })).toContainText("München, DE");
  });

  test("says when prices are down", async ({ page }) => {
    await useSession(page, OWNER_SESSION);
    await page.route("**/api/map/*quotes", (route) => route.fulfill({ status: 502, json: { error: { code: "x", message: "Kraken did not answer.", requestId: "r" } } }));
    await page.goto("/panel/CRYP");
    await expect(page.getByRole("region", { name: "Prices" })).toContainText("Prices are unavailable");
    await expect(panel(page, "Crypto").getByText("Unavailable")).toBeVisible();
  });

  for (const theme of ["light", "dark"] as const) {
    test(`has no detectable accessibility problems in the ${theme} theme`, async ({ page }) => {
      await stubPrices(page);
      await useSession(page, OWNER_SESSION);
      await useTheme(page, theme);
      for (const path of ["/monitor", "/chart/SPY", "/help", "/compare", "/country/JP", "/weather", "/watchlist", "/find#Siemens", "/alerts", "/archive", "/buzz", "/system", "/cases", "/sources", "/graph", "/"]) {
        await page.goto(path);
        await expect(page.getByRole("region", { name: "Prices", exact: true }).getByText("BTC")).toBeVisible();
        if (path === "/monitor") await panel(page, "Exploited vulnerabilities").getByRole("table").getByRole("button").first().click();
        if (path.startsWith("/chart")) await expect(page.getByRole("img", { name: /^SPY/ })).toBeVisible();
        // Checked with their data on the page, not while it loads.
        if (path === "/compare") await expect(page.getByRole("img", { name: /^Change in percent/ })).toBeVisible();
        if (path.startsWith("/country")) await expect(page.getByText(/^Air quality: 26|^26$/).first()).toBeVisible();
        if (path === "/weather") await expect(page.getByRole("link", { name: "Auckland" })).toBeVisible();
        if (path === "/buzz") await expect(page.getByRole("link", { name: "Set an alert for Atlantis" })).toBeVisible();
        if (path === "/system") await expect(page.getByRole("form", { name: "New guest pass" })).toBeVisible();
        if (path === "/alerts") await expect(page.getByRole("heading", { name: /^Alerts you have set/ })).toBeVisible();
        if (path === "/archive") await expect(page.getByRole("region", { name: "Archive results" }).getByRole("listitem").first()).toBeVisible();
        if (path.startsWith("/find")) {
          await expect(page.getByRole("region", { name: "GLEIF" })).toContainText("München");
          for (const name of ["Places", "Vulnerabilities", "US government notices"]) await expect(page.getByRole("region", { name }).getByText("Raw value").first()).toBeVisible();
        }
        const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
        expect(violations.map(({ id, nodes }) => [id, nodes[0]?.html]), path).toEqual([]);
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), path).toBe(0);
      }
    });
  }
});

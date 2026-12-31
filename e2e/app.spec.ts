import AxeBuilder from "@axe-core/playwright";
import { expect, test as base, type Page } from "@playwright/test";
import { OTHER_SESSION, OWNER_LOGIN, OWNER_SESSION } from "./settings.mjs";

const COOKIE = "__Host-darshan-session";
const cookie = (session: string) => ({ headers: { Cookie: `${COOKIE}=${session}` } });
// Browsers accept __Host- cookies only from https addresses, except when localhost itself sets them.
const useSession = (page: Page, session: string) =>
  page.context().addCookies([{ name: COOKIE, value: session, url: "https://localhost", secure: true, httpOnly: true, sameSite: "Lax" }]);

/** Fails the test if the browser reports an error, including anything the CSP blocks. */
const test = base.extend<{ signedIn: Page }>({
  signedIn: async ({ page }, use) => {
    const problems: string[] = [];
    page.on("console", (message) => {
      if (message.type() === "error") problems.push(message.text());
    });
    page.on("pageerror", (error) => problems.push(error.message));
    await useSession(page, OWNER_SESSION);
    await use(page);
    expect(problems).toEqual([]);
  },
});

test.describe("signed out", () => {
  for (const path of ["/", "/system", "/index.html", "/theme.js", "/favicon.svg", "/api/session", "/api/system", "/api/unknown", "/auth/unknown"]) {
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
  await expect(page.getByText("Protected")).toBeVisible();
  await expect(page).toHaveURL(/\/system$/);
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
  await page.goto("/");
  await expect(page).toHaveURL(/\/system$/);
  await expect(page.getByRole("heading", { name: "System status" })).toBeVisible();
  await expect(page.getByText("Protected")).toBeVisible();
  await expect(page.getByText("Up to date")).toBeVisible();
  await expect(page.getByText("0005_github_sign_in.sql")).toBeVisible();
  await expect(page.getByText(OWNER_LOGIN).first()).toBeVisible();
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
  await page.getByLabel("Theme").selectOption("dark");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(page.getByLabel("Theme")).toHaveValue("dark");
});

for (const theme of ["light", "dark"] as const) {
  test(`has no detectable accessibility problems in the ${theme} theme`, async ({ signedIn: page }) => {
    await page.emulateMedia({ colorScheme: theme });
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

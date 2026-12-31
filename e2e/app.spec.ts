import { readFileSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { expect, test as base, type Page } from "@playwright/test";
import { OWNER, TOKEN_FILE } from "./settings.mjs";

const tokens = () => JSON.parse(readFileSync(TOKEN_FILE, "utf8")) as { owner: string; other: string };

/** Fails the test if the browser reports an error, including anything the CSP blocks. */
const test = base.extend<{ signedIn: Page }>({
  signedIn: async ({ page }, use) => {
    const problems: string[] = [];
    page.on("console", (message) => {
      if (message.type() === "error") problems.push(message.text());
    });
    page.on("pageerror", (error) => problems.push(error.message));
    await page.setExtraHTTPHeaders({ "Cf-Access-Jwt-Assertion": tokens().owner });
    await use(page);
    expect(problems).toEqual([]);
  },
});

test.describe("signed out", () => {
  for (const path of ["/", "/system", "/index.html", "/theme.js", "/favicon.svg", "/api/session", "/api/system", "/api/unknown"]) {
    test(`cannot reach ${path}`, async ({ request }) => {
      const response = await request.get(path);
      expect(response.status()).toBe(401);
      expect(await response.text()).not.toContain("<script");
    });
  }

  test("cannot fetch the app's own script files", async ({ request }) => {
    const html = await (await request.get("/", { headers: { "Cf-Access-Jwt-Assertion": tokens().owner } })).text();
    const script = /src="(\/assets\/[^"]+\.js)"/.exec(html)?.[1];
    expect(script).toBeTruthy();
    expect((await request.get(script ?? "")).status()).toBe(401);
  });

  test("another signed-in person is refused", async ({ request }) => {
    expect((await request.get("/", { headers: { "Cf-Access-Jwt-Assertion": tokens().other } })).status()).toBe(403);
  });
});

test("shows the owner and a migrated database", async ({ signedIn: page }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/system$/);
  await expect(page.getByRole("heading", { name: "System status" })).toBeVisible();
  await expect(page.getByText("Protected")).toBeVisible();
  await expect(page.getByText("Up to date")).toBeVisible();
  await expect(page.getByText("0004_case_integrity.sql")).toBeVisible();
  await expect(page.getByText(OWNER).first()).toBeVisible();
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
  await page.setExtraHTTPHeaders({ "Cf-Access-Jwt-Assertion": tokens().owner });
  await page.route("**/api/**", (route) => route.fulfill({ status: 302, headers: { location: "https://e2e-team.cloudflareaccess.com/login" } }));
  await page.goto("/system");
  await expect(page.getByRole("alert")).toContainText("Your session has ended");
  await expect(page.getByRole("button", { name: "Reload to sign in" })).toBeVisible();
  await page.screenshot({ path: `.tmp/shots/${test.info().project.name}-signed-out.png`, fullPage: true });
});

test("an unknown address gets a real answer", async ({ signedIn: page }) => {
  await page.goto("/no-such-page");
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
});

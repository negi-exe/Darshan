import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SEARCH_IDS } from "../../src/shared/map";
import { SEARCHES } from "../../src/worker/map/search";
import type { JsonAnswer, JsonRequest, SourceClient } from "../../src/worker/sources/http";
import { gleif } from "../../src/worker/sources/gleif";
import { nvd } from "../../src/worker/sources/nvd";
import { call, callAsOwner, ORIGIN } from "./helpers";

let logged: string[];
beforeEach(async () => {
  await env.DB.batch(["source_health", "source_usage", "source_limits", "user_rate_limits", "sessions"].map((table) => env.DB.prepare(`DELETE FROM ${table}`)));
  vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("unexpected outbound request"));
  logged = [];
  for (const level of ["log", "warn", "error"] as const) vi.spyOn(console, level).mockImplementation((line: unknown) => { logged.push(String(line)); });
});
afterEach(() => { vi.restoreAllMocks(); });

const post = (body: unknown, headers: Record<string, string> = {}) => ({ method: "POST", headers: { "content-type": "application/json", origin: ORIGIN, "sec-fetch-site": "same-origin", ...headers }, body: typeof body === "string" ? body : JSON.stringify(body) });

describe("searches", () => {
  it("needs sign-in and this site", async () => {
    expect((await call("/api/search/places", post({ text: "Rotterdam" }))).status).toBe(401);
    expect((await callAsOwner("/api/search/places", post({ text: "Rotterdam" }, { origin: "https://evil.example", "sec-fetch-site": "cross-site" }))).status).toBe(403);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("passes the answer on, and keeps the text out of the logs and the browser's cache", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response("{}"));
    const response = await callAsOwner("/api/search/places", post({ text: "Secretville & x=1" }));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("x-source-url")).toBe("https://geocoding-api.open-meteo.com/v1/search?name=Secretville+%26+x%3D1&count=10&language=en&format=json");
    expect(logged.join("\n")).not.toContain("Secretville");
    expect(await env.DB.prepare("SELECT successes FROM source_usage WHERE source_id = 'search-places'").first()).toEqual({ successes: 1 });
  });

  it("refuses bad text, bad positions, unknown sources and large bodies", async () => {
    for (const [path, body, status] of [["places", { text: "a" }, 400], ["places", "nonsense", 400], ["forecast", { text: "Rotterdam" }, 400], ["forecast", { text: "99,10" }, 400], ["air", { text: "10,10&x=1" }, 400], ["evil", { text: "abc" }, 404], ["places", { text: "a".repeat(9_000) }, 413]] as const) {
      expect((await callAsOwner(`/api/search/${path}`, post(body))).status, `${path} ${JSON.stringify(body).slice(0, 40)}`).toBe(status);
    }
    expect(fetch).not.toHaveBeenCalled();
  });

  it("asks one fixed host for each, whatever the text", () => {
    const now = new Date("2026-12-31T00:00:00Z");
    const hosts = SEARCH_IDS.map((id) => new URL(SEARCHES[id](id === "forecast" || id === "air" ? "-10.5,20" : "https://evil.example/?a=b#c", now) ?? "").host);
    expect(hosts).toEqual(["geocoding-api.open-meteo.com", "services.nvd.nist.gov", "www.federalregister.gov", "api.open-meteo.com", "air-quality-api.open-meteo.com"]);
    expect(SEARCHES.cves("x", now)).toContain("pubStartDate=2026-09-03T00%3A00%3A00.000Z&pubEndDate=2026-12-31");
  });

  it("allows only a country code for an economy", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response("[]"));
    expect((await callAsOwner("/api/map/economy?country=JP")).headers.get("x-source-url")).toMatch(/^https:\/\/api\.worldbank\.org\/v2\/country\/JP\/indicator\//);
    for (const query of ["economy", "economy?country=jp", "economy?country=../x", "economy?country=JPN"]) expect((await callAsOwner(`/api/map/${query}`)).status, query).toBe(400);
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});

const context = (answer: (url: string) => unknown) => ({
  now: () => new Date("2026-12-31T00:00:00Z"),
  client: { getJson: <T>({ url, schema }: JsonRequest<T>): Promise<JsonAnswer<T>> => { const body = answer(url); return Promise.resolve(body === undefined ? { found: false, url } : { found: true, body: schema.parse(body), url }); } } as unknown as SourceClient,
});
/** A finished answer, whether or not it found anything. */
async function finished(answer: ReturnType<typeof gleif.lookup>) {
  const result = await answer;
  if (!("findings" in result)) throw new Error(result.message);
  return result;
}
const company = (id: string, name: string, entity: object = {}) => ({ id, attributes: { entity: { legalName: { name }, headquartersAddress: { addressLines: ["1 Private Road"], city: "Berlin", country: "DE" }, category: "GENERAL", status: "ACTIVE", ...entity }, registration: { status: "ISSUED" } } });

describe("GLEIF", () => {
  it("puts the closest active name first, and drops people and street addresses", async () => {
    const data = [company("A1", "Old Acme", { status: "INACTIVE" }), company("A2", "Jane Person", { category: "SOLE_PROPRIETOR" }), company("A3", "The Acme Fund"), company("A4", "ACME")];
    const answer = await finished(gleif.lookup({ type: "org", value: "Acme" }, context(() => ({ data, meta: { pagination: { total: 50 } } }))));
    expect(answer).toMatchObject({ status: "ok", findings: [{ title: "ACME" }, { title: "The Acme Fund" }, { title: "Old Acme" }] });
    expect(answer.notes.join(" ")).toMatch(/50 matches.*1 left out, because it is a person/);
    expect(JSON.stringify(answer)).not.toMatch(/Jane|Private Road/);
  });

  it("adds the parents of one LEI", async () => {
    const lei = "W38RGI023J3WT1HWRP32";
    const answer = await finished(gleif.lookup({ type: "org", value: lei.toLowerCase() }, context((url) => (url.endsWith("ultimate-parent") ? undefined : { data: url.endsWith("direct-parent") ? company("P1", "Parent SE") : company(lei, "Siemens") }))));
    expect(answer.findings.map(({ title, value }) => `${title}: ${value}`)).toEqual([`Siemens: LEI ${lei}, Berlin, DE, active`, "Direct parent: Parent SE, LEI P1"]);
  });
});

describe("NVD", () => {
  const cve = { id: "CVE-2024-3400", published: "2024-04-12T08:15:06.230", lastModified: "2026-10-01T00:00:00.000", descriptions: [{ lang: "es", value: "hola" }, { lang: "en", value: "A command injection." }], metrics: { cvssMetricV31: [{ type: "Secondary", cvssData: { version: "3.1", baseScore: 9.8, vectorString: "x", baseSeverity: "CRITICAL" } }, { type: "Primary", cvssData: { version: "3.1", baseScore: 10, vectorString: "x", baseSeverity: "CRITICAL" } }] }, weaknesses: [{ description: [{ value: "CWE-20" }, { value: "NVD-CWE-noinfo" }] }] };
  it("gives the description, severity and weakness", async () => {
    const { findings } = await finished(nvd.lookup({ type: "cve", value: cve.id }, context(() => ({ vulnerabilities: [{ cve }] }))));
    expect(findings.slice(0, 4).map(({ value }) => value)).toEqual(["A command injection.", "10 of 10, critical (CVSS 3.1)", "CWE-20", "2024-04-12"]);
  });
  it("says when it has no entry", async () => {
    expect(await nvd.lookup({ type: "cve", value: cve.id }, context(() => ({ vulnerabilities: [] })))).toMatchObject({ status: "empty", notes: ["NVD has no entry for this number."] });
  });
});

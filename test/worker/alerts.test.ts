import { createExecutionContext, waitOnExecutionContext } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Alerts } from "../../src/shared/alerts";
import { sliceName } from "../../src/shared/map";
import worker from "../../src/worker/index";
import { checkAlerts } from "../../src/worker/jobs/check-alerts";
import { addSession, call, callAsOwner, configured, ORIGIN, SESSION } from "./helpers";

type Answer = () => Response;
let answers: Record<string, Answer>;
let asked: string[];
let logged: string[];
const NOW = new Date("2026-12-31T10:04:00.000Z");

const price = (last: string) => () => Response.json({ error: [], result: { XXBTZUSD: { c: [last, "1"] } } });
const quakes = (...rows: [id: string, mag: number, hoursAgo: number][]) => () => Response.json({
  features: rows.map(([id, mag, hours]) => ({ id, properties: { mag, place: "near the coast", time: NOW.getTime() - hours * 3_600_000, url: `https://earthquake.usgs.gov/earthquakes/eventpage/${id}` } })),
});
const weather = (max: (number | null)[]) => ({ daily: { time: ["2026-12-31", "2027-01-01"], temperature_2m_max: max, temperature_2m_min: [1, -4], precipitation_sum: [0, 30], wind_speed_10m_max: [10, 20] } });

beforeEach(async () => {
  await env.DB.batch(["alert_rules", "headline_slices", "source_health", "source_usage", "source_limits", "user_rate_limits", "sessions"].map((table) => env.DB.prepare(`DELETE FROM ${table}`)));
  answers = { "api.kraken.com": price("100"), "earthquake.usgs.gov": quakes(), "api.open-meteo.com": () => Response.json(weather([5, 9])) };
  asked = [];
  vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
    const url = new URL(input instanceof Request ? input.url : input);
    asked.push(url.href);
    const answer = answers[url.hostname];
    return answer ? Promise.resolve(answer()) : Promise.reject(new Error("unexpected outbound request"));
  });
  logged = [];
  for (const level of ["log", "warn", "error"] as const) vi.spyOn(console, level).mockImplementation((line: unknown) => { logged.push(String(line)); });
});
afterEach(() => { vi.restoreAllMocks(); });

const post = (body?: unknown) => ({ method: "POST", headers: { "content-type": "application/json", origin: ORIGIN, "sec-fetch-site": "same-origin" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
const read = async () => (await callAsOwner("/api/alerts")).json<Alerts>();
const add = async (body: unknown) => {
  const response = await callAsOwner("/api/alerts", post(body));
  expect(response.status).toBe(200);
  return response.json<Alerts>();
};
const btc = (threshold = 150) => ({ kind: "price", subject: "BTC", measure: "above", threshold });

describe("setting alerts", () => {
  it("needs sign-in", async () => {
    for (const [path, init] of [["/api/alerts"], ["/api/alerts", post(btc())], ["/api/alerts/seen", post()], ["/api/headlines"], ["/api/headlines/search", post({})]] as const) {
      expect((await call(path, init)).status, path).toBe(401);
    }
  });

  it("checks a new alert straight away and shows what it found", async () => {
    const { rules, hits } = await add(btc());
    expect(rules).toMatchObject([{ kind: "price", label: "BTC", threshold: 150, checkedValue: "100", problem: null }]);
    expect(hits).toEqual([]);
    expect(asked).toEqual(["https://api.kraken.com/0/public/Ticker?pair=XXBTZUSD"]);
  });

  it.each([
    ["an unknown symbol", { ...btc(), subject: "https://evil.example" }], ["no number", { ...btc(), threshold: null }], ["a place that is not a position", { kind: "weather", subject: "Paris", label: "Paris", measure: "wind", threshold: 10 }],
    ["a position off the map", { kind: "weather", subject: "95,10", label: "x", measure: "wind", threshold: 10 }], ["a small earthquake", { kind: "quake", threshold: 2 }], ["words that are too short", { kind: "headline", subject: "a!" }],
  ])("refuses %s", async (_name, body) => {
    expect((await callAsOwner("/api/alerts", post(body))).status).toBe(400);
    expect(asked).toEqual([]);
  });

  it("refuses the same alert twice, and more than 25", async () => {
    await add(btc());
    expect((await callAsOwner("/api/alerts", post(btc()))).status).toBe(409);
    await env.DB.batch(Array.from({ length: 24 }, (_, index) => env.DB.prepare("INSERT INTO alert_rules (id, owner_id, kind, subject, label, measure, threshold, created_at) VALUES (?, 1001, 'headline', ?, 'x', 'words', 0, 'now')").bind(`r${index}`, `w${index}`)));
    expect(await (await callAsOwner("/api/alerts", post(btc(160)))).json()).toMatchObject({ error: { code: "too_many_alerts" } });
  });

  it("never shows or deletes someone else's", async () => {
    const id = (await add(btc())).rules[0]?.id ?? "";
    const env2 = { ...configured, GITHUB_OWNER_ID: "2002" };
    const headers = { ...post().headers, cookie: `${SESSION}=${await addSession({ userId: 2002 })}` };
    expect(await (await call("/api/alerts", { headers, env: env2 })).json()).toEqual({ rules: [], hits: [], unseen: 0 });
    const theirs = await call(`/api/alerts/${id}/delete`, { ...post(), headers, env: env2 });
    const missing = await call("/api/alerts/nothing/delete", { ...post(), headers, env: env2 });
    expect([theirs.status, missing.status]).toEqual([404, 404]);
    expect((await callAsOwner(`/api/alerts/${id}/delete`, post())).status).toBe(204);
    expect((await read()).rules).toEqual([]);
  });
});

describe("checking alerts", () => {
  it("alerts once each time a price crosses the line", async () => {
    await add(btc());
    const check = async (last: string, minute: number) => { answers["api.kraken.com"] = price(last); await checkAlerts(env.DB, new Date(NOW.getTime() + minute * 60_000)); };
    await check("151", 15);
    await check("152", 30);
    expect((await read()).hits).toMatchObject([{ title: "BTC is 151, above 150", link: "/chart/BTC", sourceName: "Kraken", raw: { c: ["151", "1"] }, seen: false }]);
    await check("149", 45);
    await check("155", 60);
    const { hits, unseen } = await read();
    expect([hits.length, unseen]).toEqual([2, 2]);
    expect((await callAsOwner("/api/alerts/seen", post())).status).toBe(204);
    expect((await read()).unseen).toBe(0);
  });

  it("keeps the last good answer when a source fails, and does not call it a change", async () => {
    await add(btc(50));
    expect((await read()).hits).toHaveLength(1);
    answers["api.kraken.com"] = () => new Response("down", { status: 404 });
    expect(await checkAlerts(env.DB, NOW)).toEqual({ rules: 1, failed: 1 });
    answers["api.kraken.com"] = () => Response.json({ error: ["EService:Busy"] });
    await checkAlerts(env.DB, NOW);
    expect((await read()).rules).toMatchObject([{ checkedValue: "100", problem: "Kraken could not answer." }]);
    answers["api.kraken.com"] = price("0");
    await checkAlerts(env.DB, NOW);
    expect((await read()).rules).toMatchObject([{ checkedValue: "100", problem: "Kraken gave no price for this." }]);
    answers["api.kraken.com"] = price("101");
    await checkAlerts(env.DB, NOW);
    const { rules, hits } = await read();
    expect(rules).toMatchObject([{ checkedValue: "101", problem: null }]);
    expect(hits).toHaveLength(1);
  });

  it("alerts once for each earthquake and leaves out old ones", async () => {
    answers["earthquake.usgs.gov"] = quakes(["a", 6.1, 2], ["b", 5.2, 1], ["c", 7, 30]);
    await env.DB.prepare("INSERT INTO alert_rules (id, owner_id, kind, subject, label, measure, threshold, created_at) VALUES ('q', 1001, 'quake', '', 'Earthquakes', 'magnitude', 6, 'now')").run();
    await checkAlerts(env.DB, NOW);
    await checkAlerts(env.DB, NOW);
    expect((await read()).hits.map(({ title }) => title)).toEqual(["Magnitude 6.1 earthquake, near the coast"]);
  });

  it("asks for all places at once, once an hour, and alerts once a day", async () => {
    const rule = (id: string, subject: string, measure: string, threshold: number) => env.DB.prepare("INSERT INTO alert_rules (id, owner_id, kind, subject, label, measure, threshold, created_at) VALUES (?, 1001, 'weather', ?, 'Place', ?, ?, 'now')").bind(id, subject, measure, threshold);
    await env.DB.batch([rule("1", "1,2", "hottest", 30), rule("2", "3,4", "coldest", 0), rule("3", "3,4", "rain", 20), rule("4", "3,4", "wind", 50)]);
    answers["api.open-meteo.com"] = () => Response.json([weather([31, null]), weather([5, 9])]);
    await checkAlerts(env.DB, NOW);
    await checkAlerts(env.DB, NOW);
    await checkAlerts(env.DB, new Date(NOW.getTime() + 15 * 60_000));
    expect(asked).toHaveLength(2);
    expect(asked[0]).toContain("latitude=1,3&longitude=2,4&");
    expect((await read()).hits.map(({ title }) => title).sort()).toEqual(["Place: a high of 31 °C forecast for 2026-12-31", "Place: a low of -4 °C forecast for 2027-01-01", "Place: rain or melted snow of 30 mm forecast for 2027-01-01"]);
  });

  it("runs from the timer, which cleans up only once a day", async () => {
    await add(btc());
    const run = async (cron: string) => {
      const ctx = createExecutionContext();
      await worker.scheduled({ cron, scheduledTime: NOW.getTime(), noRetry: () => undefined }, configured);
      await waitOnExecutionContext(ctx);
      return logged.at(-1);
    };
    expect(await run("4-59/15 * * * *")).toBe('{"event":"check_alerts","rules":1,"failed":0}');
    expect(await run("17 8 * * *")).toContain('"event":"clean_up"');
    expect(logged.join()).not.toContain("BTC");
  });
});

describe("headline archive", () => {
  const slice = sliceName(Date.now() - 3_600_000);
  const today = `${slice.slice(0, 4)}-${slice.slice(4, 6)}-${slice.slice(6, 8)}`;
  const item = (title: string, url = `https://news.example/${title.length}`) => ({ title, url, outlet: "Example", date: "2026-12-31T00:00:00Z" });
  const save = (items: unknown[], name = slice) => callAsOwner("/api/headlines", post({ slice: name, retrievedAt: new Date().toISOString(), items }));
  const search = async (text: string, from = today, to = today) => (await callAsOwner("/api/headlines/search", post({ text, from, to }))).json<{ results: { title: string; sourceUrl: string }[]; slices: number; more: boolean }>();

  it("saves a quarter-hour once and finds words in any order", async () => {
    expect(await (await save([item("Tanker seized in the Strait of Hormuz"), item("Flood warning; 100% \"rain\"")])).json()).toEqual({ saved: true, alerts: 0 });
    expect(await (await save([item("Something else")])).json()).toEqual({ saved: false, alerts: 0 });
    const { results, slices } = await search("hormuz TANKER");
    expect(slices).toBe(1);
    expect(results).toMatchObject([{ title: "Tanker seized in the Strait of Hormuz", sourceUrl: `https://storage.googleapis.com/data.gdeltproject.org/gdeltv3/gal/${String(BigInt(slice) + 100n)}.gal.json.gz` }]);
    expect((await search("%")).results).toHaveLength(2);
    expect((await search("volcano")).results).toEqual([]);
    expect(await search("", "2020-01-01", "2020-01-02")).toMatchObject({ results: [], slices: 0 });
    expect(await (await callAsOwner("/api/headlines")).json()).toEqual({ recent: [slice], slices: 1, headlines: 2, oldest: slice });
    expect(logged.join()).not.toMatch(/hormuz|volcano/i);
  });

  it("refuses old quarter-hours, links that are not web pages, and dates that are not dates", async () => {
    expect((await save([], "20200101000000")).status).toBe(400);
    expect((await save([item("x", "javascript:alert(1)")])).status).toBe(400);
    expect((await callAsOwner("/api/headlines/search", post({ text: "", from: "x", to: today }))).status).toBe(400);
  });

  it("alerts on the start of a word", async () => {
    await add({ kind: "headline", subject: "  Strait " });
    await add({ kind: "headline", subject: "rait" });
    expect(await (await save([item("Two straits closed"), item("Portrait of a city")])).json()).toEqual({ saved: true, alerts: 1 });
    expect((await read()).hits).toMatchObject([{ title: "Two straits closed", sourceName: "GDELT", raw: { outlet: "Example" } }]);
  });

  it("fetches one missed quarter-hour, and says when there is none", async () => {
    answers["storage.googleapis.com"] = () => new Response("none", { status: 404 });
    expect((await callAsOwner(`/api/map/headlines?slice=${slice}`)).status).toBe(204);
    expect(asked).toHaveLength(1);
    expect((await callAsOwner("/api/map/headlines?slice=20200101000000")).status).toBe(400);
  });
});

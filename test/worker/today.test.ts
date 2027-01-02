import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { lookSchema } from "../../src/shared/today";
import { callAsOwner, ORIGIN, OWNER_ID } from "./helpers";

const AT = "2027-01-01T00:00:00.000Z";
const LATER = "2027-01-02T00:00:00.000Z";
const save = (body: unknown) => callAsOwner("/api/today", { method: "POST", headers: { origin: ORIGIN, "content-type": "application/json" }, body: JSON.stringify(body) });
const read = async () => lookSchema.parse(await (await callAsOwner("/api/today")).json()).look;
const nothing = { seen: {}, alertsUpTo: null, changesUpTo: null };

beforeEach(async () => {
  await env.DB.batch(["today_looks", "alert_rules", "watchlist_items"].map((table) => env.DB.prepare(`DELETE FROM ${table}`)));
});

describe("catching up", () => {
  it("remembers one look, and replaces it with the next", async () => {
    expect(await read()).toBeNull();
    const seen = { prices: { at: AT, values: { BTC: 100.5 } }, wars: { at: AT, values: { "Module:A map": 12 } } };
    expect((await save({ ...nothing, seen })).status).toBe(200);
    const first = await read();
    expect(first?.seen).toEqual(seen);
    expect(Math.abs(Date.now() - Date.parse(first?.at ?? ""))).toBeLessThan(60_000);
    await save({ ...nothing, seen: {} });
    expect((await read())?.seen).toEqual({});
    expect(await env.DB.prepare("SELECT count(*) AS n FROM today_looks").first("n")).toBe(1);
  });

  it("marks only what was shown as read, and only the owner's", async () => {
    const rule = (id: string, who: number) => env.DB.prepare("INSERT INTO alert_rules (id, owner_id, kind, subject, label, measure, threshold, created_at) VALUES (?, ?, 'quake', '', 'Earthquakes', 'magnitude', 6, ?)").bind(id, who, AT);
    const hit = (id: string, ruleId: string, at: string) =>
      env.DB.prepare("INSERT INTO alert_hits (id, rule_id, event_key, title, source_name, source_url, retrieved_at, raw_json) VALUES (?, ?, ?, 'M 6.0', 'USGS', 'https://source.example/', ?, '{}')").bind(id, ruleId, id, at);
    await env.DB.batch([rule("mine", OWNER_ID), rule("theirs", OWNER_ID + 1), hit("shown", "mine", AT), hit("newer", "mine", LATER), hit("other", "theirs", AT)]);
    await env.DB.batch([
      env.DB.prepare("INSERT INTO watchlist_items (id, owner_id, indicator_type, indicator_value, created_at) VALUES ('item', ?, 'domain', 'example.com', ?)").bind(OWNER_ID, AT),
      ...[["c1", AT], ["c2", LATER]].map(([id, at]) => env.DB.prepare("INSERT INTO watchlist_changes (id, item_id, check_kind, before_json, after_json, raw_json, source_url, before_at, detected_at) VALUES (?, 'item', 'dns', '{}', '{}', '{}', 'https://source.example/', ?, ?)").bind(id, AT, at)),
    ]);
    await save({ ...nothing, alertsUpTo: AT, changesUpTo: AT });
    const unseen = async (table: string) => (await env.DB.prepare(`SELECT id FROM ${table} WHERE seen_at IS NULL ORDER BY id`).all<{ id: string }>()).results.map(({ id }) => id);
    expect(await unseen("alert_hits")).toEqual(["newer", "other"]);
    expect(await unseen("watchlist_changes")).toEqual(["c2"]);
  });

  it.each([
    ["no body", undefined], ["an unknown price", { ...nothing, seen: { prices: { at: AT, values: { NOPE: 1 } } } }], ["a price of nothing", { ...nothing, seen: { prices: { at: AT, values: { BTC: 0 } } } }],
    ["a time that is none", { ...nothing, alertsUpTo: "yesterday" }], ["no times", { seen: {} }],
  ])("refuses %s", async (_name, body) => {
    expect((await save(body)).status).toBe(400);
    expect(await read()).toBeNull();
  });
});

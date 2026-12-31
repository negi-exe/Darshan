import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { caseListSchema, caseSchema, savedSchema, type Save } from "../../src/shared/cases";
import { addSession, call, configured, ORIGIN, OWNER_ID, SESSION } from "./helpers";

const AT = "2026-12-31T10:00:00.000Z";
/** Darshan has one owner, so another owner is the same site set up for someone else. */
const people = { me: OWNER_ID, other: 2002 };
type Person = keyof typeof people;
const ask = async (path: string, body?: unknown, who: Person = "me") => {
  const cookie = `${SESSION}=${await addSession({ userId: people[who] })}`;
  return call(path, { env: { ...configured, GITHUB_OWNER_ID: String(people[who]) }, ...(body === undefined ? { headers: { cookie } } : { method: "POST", headers: { cookie, origin: ORIGIN, "content-type": "application/json" }, body: JSON.stringify(body) }) });
};
const make = async (title = "Test", who: Person = "me") => (await (await ask("/api/cases", { title }, who)).json<{ id: string }>()).id;
const open = async (id: string) => caseSchema.parse(await (await ask(`/api/cases/${id}`)).json());
const finding = (value: string, over: object = {}) => ({ sourceId: "dns", title: "A", value, sourceName: "Cloudflare DNS", sourceUrl: "https://cloudflare-dns.com/dns-query?name=example.com&type=A", retrievedAt: AT, raw: { data: value }, ...over });
const batch = (over: Partial<Save> = {}): Save => ({
  indicator: { type: "domain", value: "example.com" }, findings: [finding("192.0.2.1"), finding("192.0.2.2")],
  runs: [{ sourceId: "dns", sourceName: "Cloudflare DNS", sourceUrl: null, status: "ok", message: null, attemptedAt: AT }, { sourceId: "crtsh", sourceName: "crt.sh", sourceUrl: "https://crt.sh/?q=example.com", status: "unavailable", message: "No answer within 20 seconds.", attemptedAt: AT }],
  ...over,
});
const save = async (id: string, body: unknown = batch()) => savedSchema.parse(await (await ask(`/api/cases/${id}/findings`, body)).json());

beforeEach(async () => { await env.DB.prepare("DELETE FROM cases").run(); });

describe("cases", () => {
  it("keeps findings exactly, unrated, with the status of every source", async () => {
    const id = await make("  Phishing  ");
    expect(await save(id)).toEqual({ saved: 2, already: 0 });
    const kept = await open(id);
    expect(kept.title).toBe("Phishing");
    expect(kept.findings[0]).toMatchObject({ indicatorType: "domain", indicatorValue: "example.com", title: "A", value: "192.0.2.1", sourceName: "Cloudflare DNS", sourceUrl: finding("").sourceUrl, retrievedAt: AT, rawJson: '{"data":"192.0.2.1"}', reliability: null, credibility: null, ratedAt: null });
    expect(kept.runs.map(({ sourceId, status, message }) => [sourceId, status, message])).toEqual([["dns", "ok", null], ["crtsh", "unavailable", "No answer within 20 seconds."]]);
    expect(kept.events.map(({ kind }) => kind)).toEqual(["saved", "created"]);
    expect(caseListSchema.parse(await (await ask("/api/cases")).json()).cases).toMatchObject([{ id, findings: 2, tags: [], status: "open" }]);
  });

  it("saves the same finding once, and a later answer as its own", async () => {
    const id = await make();
    await save(id);
    expect(await save(id)).toEqual({ saved: 0, already: 2 });
    expect(await save(id, batch({ findings: [finding("192.0.2.1", { retrievedAt: "2027-01-01T10:00:00.000Z" })] }))).toEqual({ saved: 1, already: 0 });
    const { findings, runs } = await open(id);
    expect([findings.length, runs.length]).toEqual([3, 2]);
  });

  it("refuses what cannot be kept: a registry that forbids it, odd addresses, too much at once", async () => {
    const id = await make();
    for (const over of [
      { sourceUrl: "https://rdap.nominet.uk/uk/domain/example.co.uk" }, { sourceUrl: "http://source.example/" }, { sourceUrl: "javascript:alert(1)" }, { sourceId: "DROP TABLE" }, { retrievedAt: "yesterday" }, { raw: "x".repeat(17_000) },
    ]) expect((await ask(`/api/cases/${id}/findings`, batch({ findings: [finding("a", over)] }))).status, JSON.stringify(over).slice(0, 60)).toBe(400);
    expect((await ask(`/api/cases/${id}/findings`, batch({ findings: Array.from({ length: 101 }, (_, n) => finding(String(n))) }))).status).toBe(400);
    for (let part = 0; part < 5; part++) await save(id, batch({ findings: Array.from({ length: 100 }, (_, n) => finding(`${part}-${n}`)) }));
    expect((await ask(`/api/cases/${id}/findings`, batch())).status).toBe(409);
    expect((await open(id)).findings).toHaveLength(500);
  });

  it("changes ratings only when asked, and clears them again", async () => {
    const id = await make();
    await save(id);
    const [first] = (await open(id)).findings;
    const path = `/api/cases/${id}/findings/${first?.id ?? ""}/rating`;
    expect((await ask(path, { reliability: "B", credibility: null })).status).toBe(204);
    expect((await open(id)).findings.map(({ reliability, credibility, ratedAt }) => [reliability, credibility, ratedAt !== null])).toEqual([["B", null, true], [null, null, false]]);
    expect((await ask(path, { reliability: null, credibility: null })).status).toBe(204);
    expect((await open(id)).findings[0]?.ratedAt).toBeNull();
    for (const wrong of [{ reliability: "G", credibility: 1 }, { reliability: "A", credibility: 7 }, { reliability: "A" }]) expect((await ask(path, wrong)).status).toBe(400);
  });

  it("edits, tags, notes, removes and closes, and the timeline says so", async () => {
    const id = await make();
    await save(id);
    const [first] = (await open(id)).findings;
    await ask(`/api/cases/${id}`, { title: "New", description: "Why" });
    await ask(`/api/cases/${id}/tags`, { tags: ["Phishing", "phishing", "bank"] });
    await ask(`/api/cases/${id}/notes`, { body: "On the finding", findingId: first?.id });
    await ask(`/api/cases/${id}/notes`, { body: "On the case" });
    let kept = await open(id);
    expect(kept).toMatchObject({ title: "New", description: "Why", tags: ["bank", "phishing"], notes: [{ findingId: first?.id }, { findingId: null }] });
    const note = kept.notes[1]?.id ?? "";
    expect((await ask(`/api/cases/${id}/notes/${note}`, { body: "Changed" })).status).toBe(204);
    expect((await ask(`/api/cases/${id}/notes/${note}/delete`, {})).status).toBe(204);
    expect((await ask(`/api/cases/${id}/findings/${first?.id ?? ""}/remove`, {})).status).toBe(204);
    await ask(`/api/cases/${id}`, { status: "closed" });
    await ask(`/api/cases/${id}/tags`, { tags: [] });
    kept = await open(id);
    expect(kept).toMatchObject({ status: "closed", tags: [], findings: [{ value: "192.0.2.2" }], notes: [{ body: "On the finding", findingId: null }] });
    expect(kept.events.map(({ kind }) => kind).reverse()).toEqual(["created", "saved", "edited", "tagged", "noted", "noted", "note deleted", "removed", "closed", "tagged"]);
    expect((await ask(`/api/cases/${id}/delete`, {})).status).toBe(204);
    for (const table of ["case_findings", "case_notes", "case_source_runs", "case_events", "case_tags"]) expect(await env.DB.prepare(`SELECT count(*) AS n FROM ${table}`).first("n"), table).toBe(0);
  });

  it("gives the same answer for someone else's case as for one that does not exist", async () => {
    const id = await make("Secret");
    await save(id);
    await ask(`/api/cases/${id}/notes`, { body: "Mine" });
    const before = await open(id);
    const [item, note] = [before.findings[0]?.id ?? "", before.notes[0]?.id ?? ""];
    const paths: [string, unknown?][] = [
      ["", undefined], ["", { title: "Taken" }], ["/delete", {}], ["/tags", { tags: ["x"] }], ["/findings", batch({ findings: [finding("new")] })], [`/findings/${item}/rating`, { reliability: "A", credibility: 1 }],
      [`/findings/${item}/remove`, {}], ["/notes", { body: "x" }], ["/notes", { body: "x", findingId: item }], [`/notes/${note}`, { body: "x" }], [`/notes/${note}/delete`, {}],
    ];
    const strip = async (response: Response) => [response.status, (await response.json<{ error: { code: string; message: string } }>()).error].map((part) => (typeof part === "object" ? [part.code, part.message] : part));
    for (const [path, body] of paths) {
      const theirs = await strip(await ask(`/api/cases/${id}${path}`, body, "other"));
      expect(theirs, path).toEqual(await strip(await ask(`/api/cases/${crypto.randomUUID()}${path}`, body, "other")));
      expect(theirs[0], path).toBe(404);
    }
    // Their own case does not open a way to things in mine.
    const own = await make("Theirs", "other");
    for (const [path, body] of [[`/findings/${item}/rating`, { reliability: "A", credibility: 1 }], [`/findings/${item}/remove`, {}], ["/notes", { body: "x", findingId: item }], [`/notes/${note}`, { body: "x" }], [`/notes/${note}/delete`, {}]] as const) {
      expect((await ask(`/api/cases/${own}${path}`, body, "other")).status, path).toBe(404);
    }
    expect(await (await ask("/api/cases", undefined, "other")).text()).not.toContain("Secret");
    expect(await open(id)).toEqual(before);
  });
});

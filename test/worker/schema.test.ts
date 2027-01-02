import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";

const NOW = "2026-01-01T00:00:00.000Z";
const run = (sql: string, ...values: unknown[]) => env.DB.prepare(sql).bind(...values).run();
const count = async (table: string) => (await env.DB.prepare(`SELECT count(*) AS n FROM ${table}`).first<{ n: number }>())?.n;

const addCase = (id: string, owner = 1001) =>
  run("INSERT INTO cases (id, owner_id, title, created_at, updated_at) VALUES (?, ?, 'Test', ?, ?)", id, owner, NOW, NOW);
const addFinding = (id: string, caseId: string, raw = "{}") =>
  run(
    `INSERT INTO case_findings (id, case_id, indicator_type, indicator_value, title, source_id, source_name, source_url, retrieved_at, raw_json, saved_at)
     VALUES (?, ?, 'domain', 'example.com', 'A record', 'doh', 'DNS', 'https://source.example/', ?, ?, ?)`,
    id, caseId, NOW, raw, NOW,
  );
const watch = (value: string, owner = 1001) =>
  run("INSERT INTO watchlist_items (id, owner_id, indicator_type, indicator_value, created_at) VALUES (?, ?, 'domain', ?, ?)", crypto.randomUUID(), owner, value, NOW);

beforeEach(async () => {
  await env.DB.batch(["cases", "watchlist_items", "lookup_cache"].map((table) => env.DB.prepare(`DELETE FROM ${table}`)));
});

describe("cases", () => {
  it("needs a real owner id", async () => {
    await expect(addCase("c1", 0)).rejects.toThrow(/CHECK/);
    await expect(addCase("c1", "owner@example.com" as unknown as number)).rejects.toThrow(/INTEGER/);
  });

  it("deletes everything in a case with the case", async () => {
    await addCase("c1");
    await addFinding("f1", "c1");
    await run("INSERT INTO case_notes (id, case_id, finding_id, body, created_at, updated_at) VALUES ('n1', 'c1', 'f1', 'note', ?, ?)", NOW, NOW);
    await run("INSERT INTO case_tags (case_id, tag) VALUES ('c1', 'phishing')");
    await run("INSERT INTO case_events (case_id, kind, created_at) VALUES ('c1', 'created', ?)", NOW);
    await run("INSERT INTO case_source_runs (id, case_id, indicator_type, indicator_value, source_id, source_name, status, attempted_at) VALUES ('r1', 'c1', 'domain', 'example.com', 'crtsh', 'crt.sh', 'unavailable', ?)", NOW);
    await run("DELETE FROM cases WHERE id = 'c1'");
    for (const table of ["case_findings", "case_notes", "case_tags", "case_events", "case_source_runs"]) expect(await count(table), table).toBe(0);
  });

  it("refuses findings for a case that does not exist", async () => {
    await expect(addFinding("f1", "nope")).rejects.toThrow(/FOREIGN KEY/);
  });
});

describe("case findings", () => {
  beforeEach(async () => {
    await addCase("c1");
    await addFinding("f1", "c1");
  });

  it.each(["raw_json", "source_url", "retrieved_at", "indicator_value", "title", "value"])("does not allow %s to change", async (column) => {
    await expect(run(`UPDATE case_findings SET ${column} = '{}' WHERE id = 'f1'`)).rejects.toThrow(/fixed snapshots/);
  });

  it("cannot be overwritten by inserting the same id again", async () => {
    await expect(
      run(
        `INSERT OR REPLACE INTO case_findings (id, case_id, indicator_type, indicator_value, title, source_id, source_name, source_url, retrieved_at, raw_json, saved_at)
         VALUES ('f1', 'c1', 'domain', 'example.com', 'Altered', 'doh', 'DNS', 'https://source.example/', ?, '{}', ?)`,
        NOW, NOW,
      ),
    ).rejects.toThrow(/fixed snapshots/);
    expect(await env.DB.prepare("SELECT title FROM case_findings WHERE id = 'f1'").first("title")).toBe("A record");
  });

  it("can only be noted from its own case", async () => {
    const note = (id: string, caseId: string, findingId: string | null) =>
      run("INSERT INTO case_notes (id, case_id, finding_id, body, created_at, updated_at) VALUES (?, ?, ?, 'note', ?, ?)", id, caseId, findingId, NOW, NOW);
    await addCase("c2", 2002);
    await expect(note("n1", "c2", "f1")).rejects.toThrow(/same case/);
    await note("n2", "c2", null);
    await expect(run("UPDATE case_notes SET finding_id = 'f1' WHERE id = 'n2'")).rejects.toThrow(/same case/);
    await note("n3", "c1", "f1");
    await expect(run("UPDATE case_notes SET case_id = 'c2' WHERE id = 'n3'")).rejects.toThrow(/same case/);
    // Deleting a finding keeps the note and clears the link.
    await run("DELETE FROM case_findings WHERE id = 'f1'");
    expect(await env.DB.prepare("SELECT finding_id FROM case_notes WHERE id = 'n3'").first()).toEqual({ finding_id: null });
  });

  it("starts unrated and records when a rating is set", async () => {
    const row = await env.DB.prepare("SELECT source_reliability, info_credibility, rated_at FROM case_findings").first();
    expect(row).toEqual({ source_reliability: null, info_credibility: null, rated_at: null });
    await expect(run("UPDATE case_findings SET source_reliability = 'B'")).rejects.toThrow(/CHECK/);
    await run("UPDATE case_findings SET source_reliability = 'B', info_credibility = 2, rated_at = ?", NOW);
  });

  it("accepts Admiralty ratings only", async () => {
    await expect(run("UPDATE case_findings SET source_reliability = 'G', rated_at = ?", NOW)).rejects.toThrow(/CHECK/);
    await expect(run("UPDATE case_findings SET info_credibility = 7, rated_at = ?", NOW)).rejects.toThrow(/CHECK/);
  });

  it("requires valid JSON for the raw value", async () => {
    await expect(addFinding("f2", "c1", "not json")).rejects.toThrow(/CHECK/);
  });
});

describe("watchlist", () => {
  it("stops at 25 items per owner", async () => {
    for (let i = 0; i < 25; i++) await watch(`host-${i}.example`);
    await expect(watch("one-more.example")).rejects.toThrow(/25 items/);
    await watch("one-more.example", 2002);
  });

  it("refuses duplicates", async () => {
    await watch("example.com");
    await expect(watch("example.com")).rejects.toThrow(/UNIQUE/);
  });
});

describe("0005_github_sign_in", () => {
  it("undoes itself instead of dropping rows that should not exist", async () => {
    await addCase("c1");
    const queries = env.TEST_MIGRATIONS.find((migration) => migration.name === "0005_github_sign_in.sql")?.queries ?? [];
    expect(queries.length).toBeGreaterThan(5);
    await expect(env.DB.batch(queries.map((sql) => env.DB.prepare(sql)))).rejects.toThrow(/CHECK/);
    expect(await count("cases")).toBe(1);
  });
});

describe("lookup cache", () => {
  it("refuses to store a failure as a result", async () => {
    await expect(
      run("INSERT INTO lookup_cache VALUES ('crtsh', 'domain', 'example.com', 'unavailable', '{}', 'https://source.example/', ?, ?, ?)", NOW, NOW, NOW),
    ).rejects.toThrow(/CHECK/);
  });
});

describe("indexes", () => {
  it.each([
    ["cases by owner", "SELECT id FROM cases WHERE owner_id = 1 ORDER BY updated_at DESC"],
    ["findings by case", "SELECT id FROM case_findings WHERE case_id = 'a' ORDER BY saved_at"],
    ["findings by indicator", "SELECT id FROM case_findings WHERE indicator_type = 'ip' AND indicator_value = 'a'"],
    ["runs by case", "SELECT id FROM case_source_runs WHERE case_id = 'a'"],
    ["notes by case", "SELECT id FROM case_notes WHERE case_id = 'a'"],
    ["notes by finding", "SELECT id FROM case_notes WHERE finding_id = 'a'"],
    ["cases by tag", "SELECT case_id FROM case_tags WHERE tag = 'a'"],
    ["events by case", "SELECT id FROM case_events WHERE case_id = 'a'"],
    ["cache entry", "SELECT result_json FROM lookup_cache WHERE source_id = 'a' AND indicator_type = 'ip' AND indicator_value = 'a'"],
    ["cache clean-up", "DELETE FROM lookup_cache WHERE delete_after < 'a'"],
    ["source limit", "SELECT next_allowed_at FROM source_limits WHERE limit_key = 'a' AND next_allowed_at > 'a'"],
    ["source limit clean-up", "DELETE FROM source_limits WHERE next_allowed_at <= 'a'"],
    ["usage of the last week", "SELECT requests FROM source_usage WHERE day >= 'a'"],
    ["waits", "SELECT limit_key FROM source_limits WHERE next_allowed_at > 'a'"],
    ["usage clean-up", "DELETE FROM source_usage WHERE day < 'a'"],
    ["rate limit clean-up", "DELETE FROM user_rate_limits WHERE window_start < 1"],
    ["session", "SELECT user_id, login FROM sessions WHERE token_hash = 'a' AND expires_at > 'a'"],
    ["session clean-up", "DELETE FROM sessions WHERE expires_at <= 'a'"],
    ["findings of an owned case", "SELECT id FROM case_findings WHERE case_id = (SELECT id FROM cases WHERE id = 'a' AND owner_id = 1) ORDER BY saved_at"],
    ["guest session", "SELECT p.id FROM guest_sessions s JOIN guest_passes p ON p.id = s.pass_id WHERE s.token_hash = 'a' AND s.expires_at > 'a' AND p.expires_at > 'a'"],
    ["guest pass by id", "SELECT id FROM guest_passes WHERE name = 'a' AND code_hash = 'a' AND expires_at > 'a'"],
    ["guest session clean-up", "DELETE FROM guest_sessions WHERE expires_at <= 'a'"],
    ["guest pass clean-up", "DELETE FROM guest_passes WHERE expires_at <= 'a'"],
    ["sessions of a pass", "DELETE FROM guest_sessions WHERE pass_id = 1"],
    ["watchlist by owner", "SELECT id FROM watchlist_items WHERE owner_id = 1"],
    ["watchlist check due", "SELECT c.item_id FROM watchlist_checks c JOIN watchlist_items i ON i.id = c.item_id WHERE c.next_at <= 'a' ORDER BY c.next_at LIMIT 1"],
    ["watchlist checks of one kind", "SELECT c.item_id FROM watchlist_checks c JOIN watchlist_items i ON i.id = c.item_id WHERE c.check_kind = 'kev'"],
    ["watchlist checks of an owner", "SELECT c.item_id FROM watchlist_items i JOIN watchlist_checks c ON c.item_id = i.id WHERE i.owner_id = 1"],
    ["watchlist clean-up", "DELETE FROM watchlist_changes WHERE detected_at < 'a'"],
    ["watchlist links", "SELECT link FROM watchlist_links WHERE owner_id = 1"],
    ["last look", "SELECT state_json FROM today_looks WHERE owner_id = 1"],
    ["alerts of an owner", "SELECT id FROM alert_rules WHERE owner_id = 1 AND kind = 'headline'"],
    ["alerts to check", "SELECT id FROM alert_rules WHERE kind IN ('price', 'weather', 'quake')"],
    ["hits of an alert", "SELECT id FROM alert_hits WHERE rule_id = 'a'"],
    ["alert clean-up", "DELETE FROM alert_hits WHERE retrieved_at < 'a'"],
    ["archive by time, newest first", "SELECT items_json FROM headline_slices WHERE owner_id = 1 AND slice BETWEEN 'a' AND 'b' ORDER BY slice DESC"],
    ["archive clean-up", "DELETE FROM headline_slices WHERE slice < 'a'"],
    ["watchlist changes", "SELECT id FROM watchlist_changes WHERE item_id = 'a' ORDER BY detected_at DESC"],
  ])("finds %s without a full scan", async (_name, sql) => {
    const { results } = await env.DB.prepare(`EXPLAIN QUERY PLAN ${sql}`).all<{ detail: string }>();
    const plan = results.map((row) => row.detail).join("; ");
    expect(plan).toMatch(/SEARCH/);
    expect(plan).not.toMatch(/SCAN|TEMP B-TREE/);
  });
});

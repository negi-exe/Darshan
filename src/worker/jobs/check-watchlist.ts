import { type CheckKind, type Facts } from "../../shared/watchlist";
import { FEEDS } from "../map/feeds";
import { namesUnder } from "../sources/certificates";
import { certspotter, readIssuances } from "../sources/certspotter";
import { askDns, CNAME, dns, RECORD_TYPES, urlFor, type RecordType } from "../sources/dns";
import { createClient, type SourceClient } from "../sources/http";
import { withoutEmails } from "../sources/redact";
import { limitStore, recordOutcome } from "../sources/store";
import { SourceError, unavailable } from "../sources/types";

const HOUR_MS = 60 * 60 * 1_000;
const DAY_MS = 24 * HOUR_MS;
/** How long an address counts as known after it was last seen. */
const KNOWN_DAYS = 30;
/** Beyond this many valid certificates a domain is too busy for one short check a day. */
const MOST_CERTIFICATES = 2_000;
const MOST_NAMES = 2_000;
const SHOWN = 20;
const NEVER = "9999-12-31T00:00:00.000Z";

interface Due { itemId: string; kind: CheckKind; value: string; nextAt: string; stateJson: string | null; retrievedAt: string | null }
interface Change { before: Facts; after: Facts; raw: unknown }
interface Result {
  /** Undefined when nothing could be read. */
  state?: object | undefined;
  sourceUrl: string;
  change?: Change | undefined;
  problem?: string;
  nextAt?: string;
}

const COLUMNS = `SELECT c.item_id AS itemId, c.check_kind AS kind, i.indicator_value AS value, c.next_at AS nextAt, c.state_json AS stateJson, c.retrieved_at AS retrievedAt
  FROM watchlist_checks c JOIN watchlist_items i ON i.id = c.item_id`;

/**
 * Makes the one check that has waited longest. One a run keeps every run within 10 ms of CPU and a few requests:
 * 25 items need at most 50 checks a day, and the timer gives 288.
 */
export async function checkWatchlist(db: D1Database, now: Date): Promise<{ kind: CheckKind; status: string } | null> {
  const due = await db.prepare(`${COLUMNS} WHERE c.next_at <= ? ORDER BY c.next_at LIMIT 1`).bind(now.toISOString()).first<Due>();
  return due && runCheck(db, due, now);
}

/** Makes one check now. Null when the item is not this owner's or is gone. */
export async function checkNow(db: D1Database, ownerId: number, itemId: string, kind: CheckKind, now: Date) {
  const due = await db.prepare(`${COLUMNS} WHERE c.item_id = ? AND c.check_kind = ? AND i.owner_id = ?`).bind(itemId, kind, ownerId).first<Due>();
  return due && runCheck(db, due, now);
}

async function runCheck(db: D1Database, due: Due, now: Date): Promise<{ kind: CheckKind; status: string }> {
  const at = now.toISOString();
  const { kind } = due;
  // CISA's list is one large file, so one reading serves every CVE.
  const group = kind === "kev" ? (await db.prepare(`${COLUMNS} WHERE c.check_kind = 'kev'`).all<Due>()).results : [due];
  // Put off before it is made. If it then uses too much time and is stopped, the others still get their turn.
  const later = new Date(now.getTime() + HOUR_MS).toISOString();
  const claimed = await db.batch(group.map((row) => db
    .prepare("UPDATE watchlist_checks SET next_at = ?, tried_at = ?, problem = 'The check was cut off before it finished.' WHERE item_id = ? AND check_kind = ? AND next_at = ?")
    .bind(later, at, row.itemId, kind, row.nextAt)));
  const mine = group.filter((_, index) => claimed[index]?.meta.changes === 1);
  if (mine.length === 0) return { kind, status: "already_running" };

  const started = Date.now();
  const client = (hosts: ReadonlySet<string>, timeoutMs?: number) => createClient(hosts, limitStore(db), { timeoutMs });
  const health = (outcome: Parameters<typeof recordOutcome>[2]) => recordOutcome(db, `watchlist-${kind}`, outcome, Date.now() - started, now);
  try {
    const results = kind === "kev" ? await checkExploited(mine, client(new Set([new URL(KEV_URL).hostname]), 20_000))
      : [kind === "dns" ? await checkDns(due, client(dns.hosts), now) : await checkCertificates(due, client(certspotter.hosts, certspotter.timeoutMs), now)];
    await db.batch([...mine.flatMap((row, index) => save(db, row, results[index] as Result, now)), ...health({ status: "ok", findings: [], retrievedAt: at, sourceUrl: "", warnings: [], notes: [] })]);
    return { kind, status: results.some(({ change }) => change) ? "changed" : "ok" };
  } catch (error) {
    if (!(error instanceof SourceError)) throw error;
    // The last good answer stays. Only the reason and the time of the next try are written.
    const { message, retryAt = "" } = error.failure;
    await db.batch([
      ...mine.map(({ itemId }) => db.prepare("UPDATE watchlist_checks SET problem = ?, next_at = ? WHERE item_id = ? AND check_kind = ?").bind(message, retryAt > later ? retryAt : later, itemId, kind)),
      ...health(error.failure),
    ]);
    return { kind, status: error.failure.status };
  }
}

function save(db: D1Database, { itemId, kind, retrievedAt }: Due, { state, sourceUrl, change, problem, nextAt }: Result, now: Date): D1PreparedStatement[] {
  const at = now.toISOString();
  const next = nextAt ?? new Date(now.getTime() + DAY_MS).toISOString();
  return [
    state === undefined
      ? db.prepare("UPDATE watchlist_checks SET next_at = ?, problem = ? WHERE item_id = ? AND check_kind = ?").bind(next, problem ?? null, itemId, kind)
      : db.prepare("UPDATE watchlist_checks SET next_at = ?, problem = ?, state_json = ?, source_url = ?, retrieved_at = ? WHERE item_id = ? AND check_kind = ?").bind(next, problem ?? null, JSON.stringify(state), sourceUrl, at, itemId, kind),
    // The item may have been removed since it was read, so its row is taken from the table.
    ...(change && retrievedAt ? [db
      .prepare(`INSERT INTO watchlist_changes (id, item_id, check_kind, before_json, after_json, raw_json, source_url, before_at, detected_at)
                SELECT ?, id, ?, ?, ?, ?, ?, ?, ? FROM watchlist_items WHERE id = ?`)
      .bind(crypto.randomUUID(), kind, JSON.stringify(change.before), JSON.stringify(change.after), JSON.stringify(change.raw), sourceUrl, retrievedAt, at, itemId)] : []),
  ];
}

// Written by this file, so these are not checked again when read.
interface DnsState { facts: Facts; known: Record<string, string> }
interface CertificateState { facts: Facts; reading: boolean; after: string | null; total: number; names: string[] | null }
interface ExploitedState { facts: Facts }
const readState = ({ stateJson }: Due): unknown => (stateJson === null ? null : JSON.parse(stateJson));

/** SOA is left out: many operators change its serial number all the time. */
const WATCHED_TYPES = ["A", "AAAA", "MX", "NS", "TXT", "CAA"] as const satisfies readonly RecordType[];
const ALIAS = "CNAME";
/** Large networks answer with a different few of their addresses each time. */
const ROTATING: readonly string[] = ["A", "AAAA", ALIAS];

async function checkDns(due: Due, client: SourceClient, now: Date): Promise<Result> {
  const before = readState(due) as DnsState | null;
  const answers = await Promise.allSettled(WATCHED_TYPES.map((type) => askDns(due.value, type, client)));
  const read: Record<string, { values: string[]; raw: unknown }> = {};
  const failed: { type: string; error: unknown }[] = [];
  answers.forEach((answer, index) => {
    const type = WATCHED_TYPES[index] as RecordType;
    if (answer.status === "rejected") { failed.push({ type, error: answer.reason }); return; }
    const take = (code: number) => {
      const records = answer.value.records.filter((record) => record.type === code);
      const values = records.map(({ data }) => (type === "TXT" || type === "CAA" ? data : data.toLowerCase()));
      return { values: withoutEmails([...new Set(values)].sort()), raw: withoutEmails({ status: answer.value.status, records }) };
    };
    read[type] = take(RECORD_TYPES[type]);
    // Every answer repeats the alias, so it is taken from one.
    if (type === "A") read[ALIAS] = take(CNAME);
  });
  if (failed.length === answers.length) throw failed.find(({ error }) => error instanceof SourceError && error.failure.status === "rate_limited")?.error ?? failed[0]?.error;

  const today = now.toISOString();
  const oldest = new Date(now.getTime() - KNOWN_DAYS * DAY_MS).toISOString();
  const known = Object.fromEntries(Object.entries(before?.known ?? {}).filter(([, seen]) => seen > oldest));
  // What could not be asked keeps its last answer, and is never a change.
  const facts: Facts = { ...before?.facts };
  const change: Change & { raw: Record<string, unknown> } = { before: {}, after: {}, raw: {} };
  for (const [type, { values, raw }] of Object.entries(read)) {
    const old = before?.facts[type];
    if (old && isChange(type, old, values, known)) {
      change.before[type] = old;
      change.after[type] = values;
      change.raw[type] = raw;
    }
    facts[type] = values;
    if (ROTATING.includes(type)) for (const value of values) known[`${type} ${value}`] = today;
  }
  return {
    state: { facts, known } satisfies DnsState,
    sourceUrl: urlFor(due.value, "A"),
    ...(Object.keys(change.after).length > 0 ? { change } : {}),
    ...(failed.length > 0 ? { problem: failed.map(({ type, error }) => `${type} records could not be read. ${error instanceof SourceError ? error.failure.message : ""}`.trim()).join(" ") } : {}),
  };
}

function isChange(type: string, old: readonly string[], values: readonly string[], known: Readonly<Record<string, string>>): boolean {
  if (old.length === 0 || values.length === 0 || !ROTATING.includes(type)) return old.join("\n") !== values.join("\n");
  return values.some((value) => !(`${type} ${value}` in known));
}

async function checkCertificates(due: Due, client: SourceClient, now: Date): Promise<Result> {
  const before = (readState(due) as CertificateState | null) ?? { facts: {}, reading: true, after: null, total: 0, names: [] };
  if (before.reading && before.total >= MOST_CERTIFICATES) {
    return { sourceUrl: "", nextAt: NEVER, problem: `This domain has more than ${MOST_CERTIFICATES.toLocaleString("en")} valid certificates. That is too many to watch, so they are not checked.` };
  }
  const { url, list } = await readIssuances(due.value, client, before.after ?? undefined);
  const entries = list.map(({ id, dns_names: all, issuer, not_before: from, not_after: until }) => {
    // Certificates can name people, so only host names under the domain are kept.
    const names = namesUnder(due.value, all);
    return { id, names, text: `${names[0] ?? "a name outside this domain"}${names.length > 1 ? ` and ${names.length - 1} more` : ""}, valid ${from.slice(0, 10)} to ${until.slice(0, 10)}, from ${issuer.friendly_name ?? issuer.name}`, raw: { id, issuer: issuer.name, notBefore: from, notAfter: until, names: names.slice(0, SHOWN) } };
  });
  const knownNames = new Set(before.names);
  const newNames = before.names ? [...new Set(entries.flatMap(({ names }) => names))].filter((name) => !knownNames.has(name)) : [];
  const names = before.names && before.names.length + newNames.length <= MOST_NAMES ? [...before.names, ...newNames] : null;
  const newest = [...entries.map(({ text }) => text).reverse(), ...(before.facts[LATEST] ?? [])].slice(0, 3);
  // The source says it is at the end only with an empty answer. Until the first of those, nothing is new.
  const reading = before.reading && entries.length > 0;
  return {
    state: { facts: { [LATEST]: newest }, reading, after: entries.at(-1)?.id ?? before.after, total: before.total + entries.length, names } satisfies CertificateState,
    sourceUrl: url,
    ...(!before.reading && entries.length > 0 ? {
      change: {
        before: { [LATEST]: before.facts[LATEST] ?? [] },
        after: { "New certificates": shorten(entries.map(({ text }) => text)), ...(newNames.length > 0 ? { "Names not seen before": shorten(newNames) } : {}) },
        raw: entries.slice(0, SHOWN).map(({ raw }) => raw),
      },
    } : {}),
    // More may be waiting, so the next run goes on from here.
    ...(entries.length > 0 ? { nextAt: now.toISOString() } : {}),
  };
}
const LATEST = "Latest certificates";
const shorten = (values: string[]) => (values.length > SHOWN ? [...values.slice(0, SHOWN), `and ${values.length - SHOWN} more`] : values);

const KEV_URL = FEEDS.exploited.urls(new Date(), undefined)[0] ?? "";
const KEV_FIELDS = { vulnerabilityName: "Name", dateAdded: "Added to the list", knownRansomwareCampaignUse: "Used for ransomware", requiredAction: "What US agencies must do", dueDate: "By" } as const;

async function checkExploited(rows: readonly Due[], client: SourceClient): Promise<Result[]> {
  const answer = await client.getStream([KEV_URL]);
  if (!answer) throw unavailable("The source answered with status 404.");
  const text = await readText(answer.body);
  // A list cut short would make an entry look removed.
  const expected = Number(/"count"\s*:\s*(\d+)/.exec(text.slice(0, 2_000))?.[1]);
  if (!(expected > 0) || !text.trimEnd().endsWith("}") || countOf(text, '"cveID"') !== expected) throw unavailable("The list arrived incomplete.");
  return rows.map((row): Result => {
    const entry = findEntry(text, row.value);
    const facts: Facts = { "In CISA’s list": [entry ? "Yes" : "No"] };
    for (const [field, label] of Object.entries(KEV_FIELDS)) if (typeof entry?.[field] === "string") facts[label] = [entry[field]];
    const old = (readState(row) as ExploitedState | null)?.facts;
    const labels = old ? [...new Set([...Object.keys(old), ...Object.keys(facts)])].filter((label) => old[label]?.[0] !== facts[label]?.[0]) : [];
    const pick = (from: Facts) => Object.fromEntries(labels.map((label) => [label, from[label] ?? []]));
    return { state: { facts } satisfies ExploitedState, sourceUrl: answer.url, ...(old && labels.length > 0 ? { change: { before: pick(old), after: pick(facts), raw: entry ?? { listed: false } } } : {}) };
  });
}

/** The file is 2 MB. Reading all of it as JSON would use most of a run's CPU time, so one entry is cut out. */
function findEntry(text: string, cve: string): Record<string, unknown> | null {
  const at = text.indexOf(`"${cve}"`);
  if (at === -1) return null;
  const start = text.lastIndexOf("{", at);
  for (let end = text.indexOf("}", at); end !== -1 && end - start < 20_000; end = text.indexOf("}", end + 1)) {
    try {
      const entry = JSON.parse(text.slice(start, end + 1)) as Record<string, unknown>;
      if (entry.cveID === cve) return entry;
      break;
    } catch {
      // The brace was inside a text. The next one may close the entry.
    }
  }
  throw unavailable("The source’s answer has an unexpected format. Its service may have changed.");
}

function countOf(text: string, part: string): number {
  let count = 0;
  for (let at = text.indexOf(part); at !== -1; at = text.indexOf(part, at + part.length)) count++;
  return count;
}

async function readText(body: ReadableStream | null): Promise<string> {
  const decoder = new TextDecoder();
  let text = "";
  try {
    for await (const chunk of (body ?? new ReadableStream()) as ReadableStream<Uint8Array>) {
      text += decoder.decode(chunk, { stream: true });
      if (text.length > 8_000_000) throw unavailable("The source’s answer is too large to process.");
    }
  } catch (error) {
    throw error instanceof SourceError ? error : unavailable("The connection was lost partway through the answer.");
  }
  return text + decoder.decode();
}

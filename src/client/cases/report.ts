import { CREDIBILITY, RELIABILITY, type Case, type SavedFinding } from "../../shared/cases";
import { INDICATOR_TYPES, type Indicator } from "../../shared/indicator";
import { parseIp } from "../../shared/ip";
import type { SourceInfo } from "../../shared/lookup";
import { describeType } from "../lib/indicator-names";

/**
 * Writes addresses so that nothing can turn them into links: hxxps://example[.]com.
 * Darshan cannot tell which are malicious, so it does this to all of them.
 */
export function defang(text: string): string {
  return text
    .replace(/\b(h)tt(ps?):\/\//gi, "$1xx$2://")
    .replace(/(?<![\w:])[0-9a-f]{0,4}(?::[0-9a-f]{0,4}){2,7}(?:\.\d{1,3}){0,3}(?![\w:])/gi, (word) => (parseIp(word) ? word.replace(/:/g, "[:]").replace(/\./g, "[.]") : word))
    .replace(/(?<![\p{L}\p{N}_.-])\d{1,3}(?:\.\d{1,3}){3}(?![\p{L}\p{N}])/gu, (word) => word.replace(/\./g, "[.]"))
    .replace(/(?:[\p{L}\p{N}_](?:[\p{L}\p{N}_-]*[\p{L}\p{N}_])?[.。．｡])+(?:xn--[a-z0-9-]+|\p{L}{2,})(?![\p{L}\p{N}])/gu, (word) => word.replace(/[.。．｡]/g, "[.]"));
}

const FAILED = { rate_limited: "Rate limited", unavailable: "Unavailable", not_configured: "Not set up" } as const;
const STATUS = { ok: "Answered", empty: "Answered, nothing found", ...FAILED } as const;
const day = (iso: string) => `${iso.slice(0, 16).replace("T", " ")} UTC`;
const minute = (iso: string) => (Number.isNaN(Date.parse(iso)) ? iso : day(new Date(iso).toISOString()));

export function describeRating({ reliability, credibility }: Pick<SavedFinding, "reliability" | "credibility">): string {
  if (!reliability && !credibility) return "Not rated";
  return [
    reliability ? `Source ${reliability}, ${RELIABILITY[reliability].toLowerCase()}` : "Source not rated",
    credibility ? `information ${credibility}, ${CREDIBILITY[credibility].toLowerCase()}` : "information not rated",
  ].join("; ");
}

export function limitations(c: Case): string[] {
  const failed = c.runs.filter(({ status }) => status in FAILED).length;
  const partial = c.runs.filter(({ status, message }) => !(status in FAILED) && message).length;
  const unrated = c.findings.filter(({ ratedAt }) => !ratedAt).length;
  return [
    "Findings come from public third-party sources. The targets themselves were not contacted or scanned.",
    "Each finding is what a source said at the time shown. It may have been wrong then, and may have changed since.",
    "A source with nothing to say does not mean that a target is safe. This report gives no threat score.",
    failed > 0 ? `${failed} ${failed === 1 ? "request" : "requests"} to sources failed, so findings may be missing. They are listed under “Sources that did not answer”.` : "No failed request to a source was recorded.",
    ...(partial > 0 ? [`${partial} ${partial === 1 ? "answer was" : "answers were"} incomplete or came with a remark. The same list has them.`] : []),
    ...(unrated > 0 ? [`${unrated} of ${c.findings.length} findings ${unrated === 1 ? "has" : "have"} not been rated by the analyst.`] : []),
    "Some sources restrict passing on or publishing their data, among them ARIN, RIPEstat, urlscan.io, abuse.ch and GreyNoise. Read their terms before sharing this report.",
  ];
}

const FANGS = "Addresses are written like example[.]com so that they cannot be opened by accident. Source links are not changed: they lead to the source, not to the target.";

interface Entry { number: number; source: number; finding: SavedFinding; notes: string[] }
interface Report {
  groups: { type: string; value: string; entries: Entry[] }[];
  notes: Case["notes"];
  sources: { number: number; name: string; url: string; first: string; last: string; count: number; terms: string | undefined }[];
  failures: Case["runs"];
  asked: Case["runs"];
}

const typeText = (type: Indicator["type"], value: string) => describeType({ type, value });

/** The order and numbering that every format shares. */
function arrange(c: Case, sources: readonly SourceInfo[]): Report {
  const appendix = new Map<string, Report["sources"][number]>();
  const groups = new Map<string, Report["groups"][number]>();
  const ordered = [...c.findings].sort((a, b) => INDICATOR_TYPES.indexOf(a.indicatorType) - INDICATOR_TYPES.indexOf(b.indicatorType) || a.indicatorValue.localeCompare(b.indicatorValue));
  ordered.forEach((finding, index) => {
    const { sourceUrl: url, sourceName: name, retrievedAt: at } = finding;
    let source = appendix.get(url);
    if (!source) appendix.set(url, (source = { number: appendix.size + 1, name, url, first: at, last: at, count: 0, terms: sources.find(({ id }) => id === finding.sourceId)?.termsUrl }));
    source.count++;
    if (at < source.first) source.first = at;
    if (at > source.last) source.last = at;
    const key = `${finding.indicatorType} ${finding.indicatorValue}`;
    let group = groups.get(key);
    if (!group) groups.set(key, (group = { type: typeText(finding.indicatorType, finding.indicatorValue), value: finding.indicatorValue, entries: [] }));
    group.entries.push({ number: index + 1, source: source.number, finding, notes: c.notes.filter(({ findingId }) => findingId === finding.id).map(({ body }) => body) });
  });
  return {
    groups: [...groups.values()], notes: c.notes.filter(({ findingId }) => !findingId), sources: [...appendix.values()],
    failures: c.runs.filter(({ status, message }) => status in FAILED || message), asked: c.runs,
  };
}

const parse = (json: string): unknown => {
  try {
    return JSON.parse(json);
  } catch {
    return json;
  }
};

/** Markdown. Everything from a source is escaped or in code, so it cannot add links, images or HTML. */
export function toMarkdown(c: Case, sources: readonly SourceInfo[], now: Date): string {
  const text = (value: string) => defang(value).replace(/[\\`*_{}[\]<>()#+\-!|~&]/g, "\\$&").replace(/^(\s*\d+)\./gm, "$1\\.");
  const lines = (value: string, indent = "") => text(value).split(/\r?\n/).join(`  \n${indent}`);
  const code = (value: string) => {
    const flat = defang(value).replace(/\s+/g, " ");
    const fence = "`".repeat(Math.max(0, ...(flat.match(/`+/g) ?? []).map((run) => run.length)) + 1);
    return `${fence}${/^`|`$/.test(flat) ? ` ${flat} ` : flat || " "}${fence}`;
  };
  const link = (url: string) => `<${url.replace(/[<>\s]/g, encodeURIComponent)}>`;
  const { groups, notes, sources: appendix, failures } = arrange(c, sources);
  const out = [
    `# ${text(c.title).replace(/\s+/g, " ")}`, "",
    `- Status: ${c.status}`, ...(c.tags.length > 0 ? [`- Tags: ${c.tags.map(text).join(", ")}`] : []),
    `- Case opened: ${minute(c.createdAt)}`, `- Report made: ${minute(now.toISOString())}`, "",
    ...(c.description ? [lines(c.description), ""] : []),
    "## Limitations", "", ...[...limitations(c), FANGS].map((line) => `- ${line}`), "",
    "## Findings", "", ...(groups.length === 0 ? ["None saved.", ""] : []),
  ];
  for (const { type, value, entries } of groups) {
    out.push(`### ${type}: ${code(value)}`, "");
    for (const { number, source, finding, notes: remarks } of entries) {
      out.push(
        `- **${number}. ${text(finding.title)}:** ${code(finding.value)}`,
        `  - Source: ${text(finding.sourceName)} (S${source}), retrieved ${minute(finding.retrievedAt)}`,
        `  - Rating: ${describeRating(finding)}`,
        ...remarks.map((note) => `  - Note: ${lines(note, "    ")}`),
        `  - Raw value: ${code(finding.rawJson)}`,
      );
    }
    out.push("");
  }
  if (notes.length > 0) out.push("## Notes", "", ...notes.flatMap(({ createdAt, body }) => [`**${minute(createdAt)}**`, "", lines(body), ""]));
  out.push("## Sources that did not answer, or answered in part", "", ...(failures.length === 0 ? ["None recorded."] : failures.map((run) => `- ${text(run.sourceName)}, asked about ${code(run.indicatorValue)} on ${minute(run.attemptedAt)}: ${STATUS[run.status]}. ${text(run.message ?? "")}`)), "");
  out.push("## Sources", "", ...appendix.map(({ number, name, url, first, last, count, terms }) => `- S${number}. ${text(name)}: ${link(url)}. ${count} ${count === 1 ? "finding" : "findings"}, retrieved ${minute(first)}${last === first ? "" : ` to ${minute(last)}`}.${terms ? ` Terms: ${link(terms)}` : ""}`), "");
  return out.join("\n");
}

/** A cell that a spreadsheet will not run as a formula. */
export function csvCell(value: string | number | null): string {
  const text = String(value ?? "");
  return `"${(/^[\s\u200b\ufeff]*[=+\-@＝＋－＠|%]/.test(text) || /^[\t\r\n]/.test(text) ? `'${text}` : text).replace(/"/g, '""')}"`;
}

export function toCsv(c: Case, sources: readonly SourceInfo[], now: Date): string {
  const header = ["record", "number", "indicator_type", "indicator", "title", "value", "source", "source_url", "retrieved_at", "saved_at", "reliability", "credibility", "status", "remark", "raw"];
  const { groups, asked, notes } = arrange(c, sources);
  const row = (record: string, cells: Partial<Record<string, string | number | null>>) => header.map((name) => csvCell(name === "record" ? record : cells[name] ?? null)).join(",");
  const rows = [
    row("case", { title: defang(c.title), value: defang(c.description), status: c.status, remark: c.tags.join("; "), retrieved_at: null, saved_at: now.toISOString() }),
    ...limitations(c).map((line) => row("limitation", { remark: line })),
    row("limitation", { remark: FANGS }),
    ...groups.flatMap(({ entries }) => entries.map(({ number, finding, notes: remarks }) => row("finding", {
      number, indicator_type: finding.indicatorType, indicator: defang(finding.indicatorValue), title: defang(finding.title), value: defang(finding.value), source: finding.sourceName, source_url: finding.sourceUrl,
      retrieved_at: finding.retrievedAt, saved_at: finding.savedAt, reliability: finding.reliability, credibility: finding.credibility, remark: defang(remarks.join("\n")), raw: defang(finding.rawJson),
    }))),
    ...notes.map(({ body, createdAt }) => row("note", { remark: defang(body), saved_at: createdAt })),
    ...asked.map((run) => row("source status", { indicator_type: run.indicatorType, indicator: defang(run.indicatorValue), source: run.sourceName, source_url: run.sourceUrl, retrieved_at: run.attemptedAt, status: STATUS[run.status], remark: defang(run.message ?? "") })),
  ];
  // The mark at the start makes Excel read it as UTF-8.
  return `\ufeff${[header.map(csvCell).join(","), ...rows].join("\r\n")}\r\n`;
}

/** The one format that keeps originals, for other programs. Each has its safe form next to it. */
export function toJson(c: Case, sources: readonly SourceInfo[], now: Date): string {
  const { sources: appendix } = arrange(c, sources);
  const { id, title, description, status, tags, createdAt, updatedAt, notes } = c;
  return `${JSON.stringify({
    format: "darshan-case", version: 1, madeAt: now.toISOString(),
    case: { id, title, description, status, tags, createdAt, updatedAt },
    limitations: [...limitations(c), "Addresses in this file are the originals. Fields that end in “Defanged” are safe to show."],
    findings: c.findings.map(({ rawJson, ...finding }) => ({ ...finding, indicatorDefanged: defang(finding.indicatorValue), valueDefanged: defang(finding.value), raw: parse(rawJson) })),
    notes,
    sourceStatuses: c.runs,
    sources: appendix.map(({ name, url, first, last, count, terms }) => ({ name, url, first, last, count, terms: terms ?? null })),
    timeline: c.events.map(({ kind, detailJson, createdAt: at }) => ({ at, kind, detail: parse(detailJson) })),
  }, null, 2)}\n`;
}

const escape = (text: string) => text.replace(/[&<>"']/g, (letter) => `&#${letter.charCodeAt(0)};`);
const STYLE = `body{font:15px/1.5 system-ui,sans-serif;color:#111;background:#fff;max-width:52rem;margin:2rem auto;padding:0 1rem}h1,h2,h3{line-height:1.25;break-after:avoid;overflow-wrap:anywhere}h2{margin-top:2rem;border-bottom:1px solid #999}code,pre{font:12.5px/1.45 ui-monospace,monospace;overflow-wrap:anywhere;white-space:pre-wrap}pre{margin:.25rem 0;padding:.4rem;border:1px solid #bbb}.f{border-top:1px solid #ccc;padding:.5rem 0;break-inside:avoid-page}.f p,.m{margin:.15rem 0;overflow-wrap:anywhere}.m{color:#444;font-size:.9em}.n{white-space:pre-wrap}a{color:#0b4f6c;overflow-wrap:anywhere}@media print{body{margin:0;max-width:none}}@page{margin:18mm}`;

/** One file with no scripts, that asks nothing of the internet. Print it to make a PDF. */
export function toHtml(c: Case, sources: readonly SourceInfo[], now: Date): string {
  const safe = (text: string) => escape(defang(text));
  const link = (url: string) => (url.startsWith("https://") ? `<a href="${escape(url)}" rel="noopener noreferrer">${escape(url)}</a>` : escape(url));
  const { groups, notes, sources: appendix, failures } = arrange(c, sources);
  const list = (items: string[]) => `<ul>${items.map((item) => `<li>${item}</li>`).join("\n")}</ul>`;
  const entry = ({ number, source, finding, notes: remarks }: Entry) => `<div class="f"><p><strong>${number}. ${safe(finding.title)}:</strong> <code>${safe(finding.value)}</code></p>
<p class="m">Source: ${escape(finding.sourceName)} (<a href="#s${source}">S${source}</a>), retrieved ${escape(minute(finding.retrievedAt))}. Rating: ${escape(describeRating(finding))}.</p>
${remarks.map((note) => `<p class="n">Note: ${safe(note)}</p>`).join("")}<p class="m">Raw value</p><pre>${safe(finding.rawJson)}</pre></div>`;
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><meta name="referrer" content="no-referrer">
<title>${safe(c.title)}</title><style>${STYLE}</style></head><body>
<h1>${safe(c.title)}</h1>
<p class="m">Status: ${c.status}.${c.tags.length > 0 ? ` Tags: ${c.tags.map(safe).join(", ")}.` : ""} Case opened ${minute(c.createdAt)}. Report made ${minute(now.toISOString())}.</p>
${c.description ? `<p class="n">${safe(c.description)}</p>` : ""}
<h2>Limitations</h2>${list([...limitations(c), FANGS].map(escape))}
<h2>Findings</h2>${groups.length === 0 ? "<p>None saved.</p>" : groups.map(({ type, value, entries }) => `<h3>${escape(type)}: <code>${safe(value)}</code></h3>\n${entries.map(entry).join("\n")}`).join("\n")}
${notes.length > 0 ? `<h2>Notes</h2>${notes.map(({ createdAt, body }) => `<p class="m">${escape(minute(createdAt))}</p><p class="n">${safe(body)}</p>`).join("\n")}` : ""}
<h2>Sources that did not answer, or answered in part</h2>${failures.length === 0 ? "<p>None recorded.</p>" : list(failures.map((run) => `${escape(run.sourceName)}, asked about <code>${safe(run.indicatorValue)}</code> on ${escape(minute(run.attemptedAt))}: ${STATUS[run.status]}. ${safe(run.message ?? "")}`))}
<h2>Sources</h2>${list(appendix.map(({ number, name, url, first, last, count, terms }) => `<span id="s${number}">S${number}.</span> ${escape(name)}: ${link(url)}. ${count} ${count === 1 ? "finding" : "findings"}, retrieved ${escape(minute(first))}${last === first ? "" : ` to ${escape(minute(last))}`}.${terms ? ` Terms: ${link(terms)}` : ""}`))}
</body></html>
`;
}

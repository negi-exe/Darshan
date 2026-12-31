import { describe, expect, it } from "vitest";
import { csvCell, defang, describeRating, toCsv, toHtml, toJson, toMarkdown } from "../../src/client/cases/report";
import type { Case, SavedFinding } from "../../src/shared/cases";
import { refang } from "../../src/shared/indicator";
import type { SourceInfo } from "../../src/shared/lookup";

const NOW = new Date("2026-12-31T12:00:00Z");
const finding = (id: string, value: string, over: Partial<SavedFinding> = {}): SavedFinding => ({
  id, indicatorType: "domain", indicatorValue: "evil.example.com", title: "TXT", value, sourceId: "dns", sourceName: "Cloudflare DNS", sourceUrl: "https://cloudflare-dns.com/dns-query?name=x&type=TXT",
  retrievedAt: "2026-12-31T10:00:00.000Z", savedAt: "2026-12-31T10:01:00.000Z", rawJson: JSON.stringify({ data: value }), reliability: null, credibility: null, ratedAt: null, ...over,
});
const HOSTILE = "`]( http://evil.example.com/x ) <img src=x onerror=alert(1)> ![a](//b.example.net)";
const kase: Case = {
  id: "c1", title: "Look at evil.example.com", description: "First line\n# Not a heading", status: "open", tags: ["bank"], createdAt: "2026-12-31T09:00:00.000Z", updatedAt: "2026-12-31T10:00:00.000Z",
  findings: [finding("f1", HOSTILE), finding("f2", '=HYPERLINK("http://evil.example.com")', { reliability: "B", credibility: 2, ratedAt: "2026-12-31T11:00:00.000Z" })],
  runs: [
    { indicatorType: "domain", indicatorValue: "evil.example.com", sourceId: "dns", sourceName: "Cloudflare DNS", sourceUrl: null, status: "ok", message: null, attemptedAt: "2026-12-31T10:00:00.000Z" },
    { indicatorType: "domain", indicatorValue: "evil.example.com", sourceId: "crtsh", sourceName: "crt.sh", sourceUrl: null, status: "unavailable", message: "No answer within 20 seconds.", attemptedAt: "2026-12-31T10:00:00.000Z" },
  ],
  notes: [{ id: "n1", findingId: "f1", body: "Points to 203.0.113.7", createdAt: "2026-12-31T10:05:00.000Z", updatedAt: "2026-12-31T10:05:00.000Z" }, { id: "n2", findingId: null, body: "+1 on this", createdAt: "2026-12-31T10:06:00.000Z", updatedAt: "2026-12-31T10:06:00.000Z" }],
  events: [{ id: 1, kind: "created", detailJson: "{}", createdAt: "2026-12-31T09:00:00.000Z" }],
};
const sources = [{ id: "dns", termsUrl: "https://terms.example/" }] as SourceInfo[];
const formats = { markdown: toMarkdown(kase, sources, NOW), html: toHtml(kase, sources, NOW), csv: toCsv(kase, sources, NOW) };

describe("defanging", () => {
  it.each([
    ["https://evil.com/a.b?c=http://x.org", "hxxps://evil[.]com/a.b?c=hxxp://x[.]org"],
    ["10 mail.evil.co.uk.", "10 mail[.]evil[.]co[.]uk."],
    ["203.0.113.7, 2001:db8::1 and ::ffff:1.2.3.4", "203[.]0[.]113[.]7, 2001[:]db8[:][:]1 and [:][:]ffff[:]1[.]2[.]3[.]4"],
    ["bücher.example and xn--bcher-kva.xn--p1ai", "bücher[.]example and xn--bcher-kva[.]xn--p1ai"],
    ["2026-12-31T10:20:30.123Z, version 2.4.7, 12:30:45", "2026-12-31T10:20:30.123Z, version 2.4.7, 12:30:45"],
  ])("writes %s so that it cannot be opened", (text, safe) => { expect(defang(text)).toBe(safe); });

  it("can be undone by the search box", () => {
    for (const value of ["https://evil.com/path", "203.0.113.7", "2001:db8::1"]) expect(refang(defang(value))).toBe(value);
  });
});

describe("reports", () => {
  it.each(Object.entries(formats))("%s has the sources, times, failures, ratings, notes and limitations", (_name, text) => {
    for (const part of ["cloudflare-dns.com/dns-query?name=x", "2026-12-31", "No answer within 20 seconds", "crt", "no threat score", "1 request to sources failed", "1 of 2 findings has not been rated", "203[.]0[.]113[.]7", "on this", "ARIN"]) {
      expect(text.replace(/&#38;|&amp;/g, "&").replace(/\\/g, ""), part).toContain(part);
    }
    expect(text).not.toMatch(/evil\.example\.com|b\.example\.net|203\.0\.113\.7/);
  });

  it("cannot be used to add HTML, links or headings", () => {
    expect(formats.html).not.toMatch(/<img|<script|onerror=alert\(1\)>/);
    expect(formats.html.match(/href="(?!https:\/\/cloudflare-dns\.com|https:\/\/terms\.example|#s)/g)).toBeNull();
    expect(formats.markdown).not.toMatch(/^# Not/m);
    // The hostile value stays inside code, fenced by more backticks than it holds.
    expect(formats.markdown).toMatch(/``` ?`|`` `\]/);
    expect(formats.markdown).toContain("\\# Not a heading");
  });

  it("stops a spreadsheet from running cells", () => {
    for (const value of ["=1+1", "+1", "-1", "@SUM(A1)", "\t=1", " =1", "＝1", "|x", "%x"]) expect(csvCell(value), value).toMatch(/^"'/);
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell(null)).toBe('""');
    expect(formats.csv).toContain(`"'=HYPERLINK(""hxxp://evil[.]example[.]com"")"`);
    expect(formats.csv).toContain(`"'+1 on this"`);
  });

  it("keeps originals in JSON, next to their safe form", () => {
    const json = JSON.parse(toJson(kase, sources, NOW)) as { findings: Record<string, unknown>[]; sourceStatuses: unknown[]; sources: unknown[]; limitations: string[] };
    expect(json.findings[0]).toMatchObject({ value: HOSTILE, raw: { data: HOSTILE }, indicatorDefanged: "evil[.]example[.]com", reliability: null });
    expect(json.sourceStatuses).toHaveLength(2);
    expect(json.sources).toEqual([{ name: "Cloudflare DNS", url: kase.findings[0]?.sourceUrl, first: "2026-12-31T10:00:00.000Z", last: "2026-12-31T10:00:00.000Z", count: 2, terms: "https://terms.example/" }]);
  });

  it("shows ratings only as the analyst set them", () => {
    expect(describeRating({ reliability: null, credibility: null })).toBe("Not rated");
    expect(describeRating({ reliability: "F", credibility: null })).toBe("Source F, cannot be judged; information not rated");
  });

  it("works for an empty case", () => {
    const empty = { ...kase, findings: [], runs: [], notes: [], description: "", tags: [] };
    for (const make of [toMarkdown, toHtml]) expect(make(empty, [], NOW)).toContain("None saved.");
    expect(toCsv(empty, [], NOW)).toContain('"case"');
  });
});

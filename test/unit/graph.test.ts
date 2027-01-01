import { describe, expect, it } from "vitest";
import { buildGraph, keyOf, MOST_EXPANDED, readExpanded, relation, withoutKinds, type Answer } from "../../src/client/graph/build";
import type { Indicator } from "../../src/shared/indicator";

const site: Indicator = { type: "domain", value: "debian.org" };
const mail: Indicator = { type: "domain", value: "mail.debian.org" };
const finding = (title: string, value: string, sourceName = "Test") => ({ title, value, sourceName, sourceUrl: "https://source.example/", retrievedAt: "2027-01-01T00:00:00.000Z", raw: value });
const answer = (about: Indicator, findings: ReturnType<typeof finding>[], sourceId = "dns"): Answer => ({ about, sourceId, linksOpen: false, findings });

describe("the relationship graph", () => {
  it("joins what several findings say into one link, and keeps each with its source", () => {
    const { nodes, edges } = buildGraph([site], [
      answer(site, [finding("A", "9.9.9.9"), finding("MX", "10 mail.debian.org."), finding("TXT", "no name here"), finding("NS", "debian.org.")]),
      answer(site, [finding("Name server", "mail.debian.org", "RDAP")], "rdap"),
    ]);
    expect([...nodes.keys()]).toEqual(["domain debian.org", "ip 9.9.9.9", "domain mail.debian.org"]);
    expect(edges.map((edge) => [edge.key, relation(edge)])).toEqual([["domain debian.org > ip 9.9.9.9", "A"], ["domain debian.org > domain mail.debian.org", "MX, Name server"]]);
    expect(edges[1]?.reasons.map(({ finding: { sourceName, sourceUrl, retrievedAt, raw } }) => [sourceName, sourceUrl, retrievedAt, raw])).toHaveLength(2);
  });

  it("stops at its limit, counts what it left out once, and keeps what was asked about", () => {
    const many = Array.from({ length: 10 }, (_, n) => finding("Name", `h${n}.debian.org`));
    const { nodes, edges, leftOut } = buildGraph([site, mail], [answer(site, [...many, ...many]), answer(mail, [finding("A", "9.9.9.9")])], 5);
    expect(nodes.size).toBe(5);
    expect(nodes.get(keyOf(mail))?.expanded).toBe(true);
    expect(leftOut).toBe(8);
    expect(edges.every(({ from, to }) => nodes.has(from) && nodes.has(to))).toBe(true);
  });

  it("hides kinds, but not what was asked about", () => {
    const graph = buildGraph([site], [answer(site, [finding("A", "9.9.9.9"), finding("MX", "10 mail.debian.org.")])]);
    const shown = withoutKinds(graph, new Set(["domain"]));
    expect([...shown.nodes.keys()]).toEqual(["domain debian.org", "ip 9.9.9.9"]);
    expect(shown.edges).toHaveLength(1);
  });

  it("does not trust the browser's history", () => {
    expect(readExpanded({ expanded: ["9.9.9.9", "debian.org", 7, "person@example.com", "9.9.9.9"] }, site)).toEqual([site, { type: "ip", value: "9.9.9.9" }]);
    expect(readExpanded("x", site)).toEqual([site]);
    expect(readExpanded({ expanded: Array.from({ length: 50 }, (_, n) => `h${n}.debian.org`) }, site)).toHaveLength(MOST_EXPANDED);
  });
});

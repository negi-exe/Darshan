import { describe, expect, it } from "vitest";
import type { Indicator } from "../../src/shared/indicator";
import { findPivots, readTrail, trailTo } from "../../src/client/lib/pivots";

const here: Indicator = { type: "domain", value: "example.org" };
const links = (value: string, source = "dns") => {
  const pieces = findPivots(value, source, here);
  expect(pieces.map(({ text }) => text).join("")).toBe(value);
  return pieces.flatMap(({ indicator }) => (indicator ? [`${indicator.type} ${indicator.value}`] : []));
};

describe("indicators inside a finding", () => {
  it.each([
    ["10 mail.example.com.", ["domain mail.example.com"]],
    ['"v=spf1 include:_spf.google.com ip4:8.8.8.8 ip4:8.8.4.0/24 -all"', ["domain _spf.google.com", "ip 8.8.8.8"]],
    ["*.shop.example.com", ["domain shop.example.com"]],
    ["AS3333, RIPE-NCC-AS", ["asn AS3333"]],
    ["2606:4700:4700::1111", ["ip 2606:4700:4700::1111"]],
    ["CVE-2024-3094", ["cve CVE-2024-3094"]],
    ["http://www.debian.org:80/, status 200", ["url http://www.debian.org/"]],
    ["example.org, 10.0.0.1, 22, 80, cpe:/a:apache:http_server:2.4.7, 193.0.0.0/21", []],
  ])("finds what can be looked up in %s", (value, expected) => { expect(links(value)).toEqual(expected); });

  it("links host names only for sources that hold them, and LEIs only for GLEIF", () => {
    expect(links("Flaw in node.js before CVE-2024-3094", "nvd")).toEqual(["cve CVE-2024-3094"]);
    expect(links("LEI W38RGI023J3WT1HWRP32, München, DE", "gleif")).toEqual(["org W38RGI023J3WT1HWRP32"]);
  });
});

describe("the trail", () => {
  const ip: Indicator = { type: "ip", value: "8.8.8.8" };
  it("grows with each step, and shrinks when going back to one", () => {
    const { trail } = trailTo([], here, ip);
    expect(trail).toEqual(["example.org"]);
    const next = trailTo(readTrail({ trail }), ip, { type: "asn", value: "AS15169" });
    expect(next.trail).toEqual(["example.org", "8.8.8.8"]);
    expect(trailTo(readTrail(next), { type: "asn", value: "AS15169" }, ip).trail).toEqual(["example.org"]);
  });

  it("ignores anything in the browser's history that is not a trail", () => {
    for (const state of [null, "x", {}, { trail: "x" }, { trail: [5, null, "10.0.0.1"] }]) expect(readTrail(state)).toEqual([]);
    expect(readTrail({ trail: Array.from({ length: 30 }, (_, index) => `h${index}.example.com`) })).toHaveLength(12);
  });
});

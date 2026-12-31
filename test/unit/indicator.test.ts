import { describe, expect, it } from "vitest";
import { detectIndicator, hostOf, refang } from "../../src/shared/indicator";
import { readResultsHash, resultsLink } from "../../src/client/lib/results-link";

const detect = (input: string) => {
  const result = detectIndicator(input);
  return result.ok ? [result.indicator.type, result.indicator.value] : ["refused", result.message];
};

describe("detectIndicator accepts", () => {
  it.each([
    // Domains
    ["example.com", "domain", "example.com"],
    ["  WWW.Example.COM.  ", "domain", "www.example.com"],
    ["example.com:8443", "domain", "example.com"],
    ["_dmarc.example.com", "domain", "_dmarc.example.com"],
    ["a-b.co.uk", "domain", "a-b.co.uk"],
    ["1and1.com", "domain", "1and1.com"],
    ["127.0.0.1.nip.io", "domain", "127.0.0.1.nip.io"],
    ["xn--mnchen-3ya.de", "domain", "xn--mnchen-3ya.de"],
    // International names
    ["münchen.de", "domain", "xn--mnchen-3ya.de"],
    ["MÜNCHEN.DE", "domain", "xn--mnchen-3ya.de"],
    ["例え.jp", "domain", "xn--r8jz45g.jp"],
    ["例え。jp", "domain", "xn--r8jz45g.jp"],
    ["пример.рф", "domain", "xn--e1afmkfd.xn--p1ai"],
    ["аpple.com", "domain", "xn--pple-43d.com"], // The first letter is Cyrillic, and the result shows it.
    // Defanged
    ["example[.]com", "domain", "example.com"],
    ["example(.)com", "domain", "example.com"],
    ["example{.}com", "domain", "example.com"],
    ["www[.]example[dot]com", "domain", "www.example.com"],
    ["example [.] com", "domain", "example.com"],
    ['"example.com",', "domain", "example.com"],
    ["hxxps://example[.]com/a?b=c", "url", "https://example.com/a?b=c"],
    ["hXXp://example[.]com", "url", "http://example.com/"],
    ["hxxp[:]//example.com/", "url", "http://example.com/"],
    ["hxxps[://]example.com/x", "url", "https://example.com/x"],
    ["8[.]8[.]8[.]8", "ip", "8.8.8.8"],
    // IP addresses
    ["8.8.8.8", "ip", "8.8.8.8"],
    ["8.8.8.8:53", "ip", "8.8.8.8"],
    ["172.15.255.255", "ip", "172.15.255.255"],
    ["172.32.0.1", "ip", "172.32.0.1"],
    ["100.128.0.1", "ip", "100.128.0.1"],
    ["223.255.255.255", "ip", "223.255.255.255"],
    ["2606:4700:4700::1111", "ip", "2606:4700:4700::1111"],
    ["2606:4700:4700:0000:0000:0000:0000:1111", "ip", "2606:4700:4700::1111"],
    ["[2606:4700:4700::1111]:443", "ip", "2606:4700:4700::1111"],
    ["2001:4860:4860::8888", "ip", "2001:4860:4860::8888"],
    ["::ffff:8.8.8.8", "ip", "8.8.8.8"],
    // AS numbers
    ["AS13335", "asn", "AS13335"],
    ["as 13335", "asn", "AS13335"],
    ["ASN13335", "asn", "AS13335"],
    ["AS64495", "asn", "AS64495"],
    ["AS65552", "asn", "AS65552"],
    // URLs
    ["https://user:secret@example.com/a#frag", "url", "https://example.com/a"],
    ["https://MÜNCHEN.de/", "url", "https://xn--mnchen-3ya.de/"],
    ["http://8.8.8.8/x", "url", "http://8.8.8.8/x"],
    ["http://[2606:4700:4700::1111]/", "url", "http://[2606:4700:4700::1111]/"],
    // Hashes
    ["D41D8CD98F00B204E9800998ECF8427E", "hash", "d41d8cd98f00b204e9800998ecf8427e"],
    ["da39a3ee5e6b4b0d3255bfef95601890afd80709", "hash", "da39a3ee5e6b4b0d3255bfef95601890afd80709"],
    ["a".repeat(64), "hash", "a".repeat(64)],
    ["b".repeat(128), "hash", "b".repeat(128)],
    // CVEs
    ["cve-2024-3094", "cve", "CVE-2024-3094"],
    ["CVE 2021 44228", "cve", "CVE-2021-44228"],
    // Organizations
    ["Cloudflare", "org", "Cloudflare"],
    ["Amazon.com,  Inc.", "org", "Amazon.com, Inc."],
    ["AS Roma", "org", "AS Roma"],
    ["AT&T", "org", "AT&T"],
    ["株式会社", "org", "株式会社"],
    ["deadbeef", "org", "deadbeef"],
  ])("%j as %s", (input, type, value) => {
    expect(detect(input)).toEqual([type, value]);
    // The Worker checks the standard form again, so it must not change.
    expect(detect(value)).toEqual([type, value]);
  });
});

describe("detectIndicator refuses", () => {
  it.each([
    ["10.0.0.1", /private network/],
    ["172.16.0.1", /private network/],
    ["172.31.255.255", /private network/],
    ["192.168.1.1", /private network/],
    ["192[.]168[.]1[.]1", /private network/],
    ["127.0.0.1", /loopback/],
    ["169.254.169.254", /link-local/],
    ["100.64.0.1", /carrier-grade/],
    ["0.0.0.0", /reserved/],
    ["203.0.113.9", /documentation/],
    ["224.0.0.1", /multicast/],
    ["255.255.255.255", /broadcast/],
    ["::1", /loopback/],
    ["::", /reserved/],
    ["fd00::1", /private network/],
    ["fe80::1", /link-local/],
    ["2001:db8::1", /documentation/],
    ["64:ff9b::1", /special or future/],
    ["::ffff:10.0.0.1", /10\.0\.0\.1 is reserved for a private/],
    ["http://192.168.0.1/admin", /private network/],
    ["http://0x7f000001/", /loopback/],
    ["http://2130706433/", /loopback/],
    ["http://[::1]:8080/", /loopback/],
    ["http://localhost/", /private or special/],
    ["localhost", /private or special/],
    ["printer.local", /\.local/],
    ["db.corp", /\.corp/],
    ["abc.onion", /\.onion/],
    ["256.1.1.1", /not a valid IP/],
    ["1.2.3", /not a valid IP/],
    ["01.2.3.4", /not a valid IP/],
    ["1:2:3", /not a valid IP/],
    ["fe80::1%eth0", /./],
    ["8.8.8.0/24", /ranges/],
    ["2606:4700::/32", /ranges/],
    ["0x7f.1", /not a valid domain/],
    ["example..com", /not a valid domain/],
    ["-example.com", /not a valid domain/],
    [`${"a".repeat(64)}.com`, /not a valid domain/],
    [`${"abcdefghi.".repeat(26)}com`, /not a valid domain/],
    ["exa$mple.com", /not a valid domain/],
    ["example.com?x", /not a valid domain/],
    ["example.com/login", /include http/],
    ["ftp://example.com/", /Only http/],
    ["javascript://example.com/%0aalert(1)", /Only http/],
    ["someone@example.com", /does not look up people/],
    ["AS0", /reserved/],
    ["AS64512", /private use/],
    ["AS65535", /reserved/],
    ["AS4200000000", /private use/],
    ["AS4294967296", /go up to/],
    ["CVE-24-1", /looks like/],
    ["", /Enter something/],
    ["   ", /Enter something/],
    ["12345", /Enter a domain/],
    ["!!", /Enter a domain/],
    ["x".repeat(3_000), /too long/],
    ["exa\u200bmple.com", /hidden characters/],
    ["example.com\u202e", /hidden characters/],
  ])("%j", (input, message) => {
    const [type, text] = detect(input);
    expect(type).toBe("refused");
    expect(text).toMatch(message);
  });
});

it("leaves ordinary text alone when refanging", () => {
  for (const text of ["Smith (Holdings) Ltd", "http://example.com/a(b).c", "hxd.example"]) expect(refang(text)).toBe(text);
});

it("finds the host of a URL", () => {
  expect(hostOf("https://www.example.com/a")).toEqual({ type: "domain", value: "www.example.com" });
  expect(hostOf("https://[2606:4700:4700::1111]/")).toEqual({ type: "ip", value: "2606:4700:4700::1111" });
});

describe("results links", () => {
  it("keeps the search after the #, where servers never see it", () => {
    const indicator = { type: "url", value: "https://example.com/a?b=c#d%" } as const;
    const url = new URL(resultsLink(indicator), "https://darshan.example");
    expect(url.pathname + url.search).toBe("/results");
    expect(readResultsHash(resultsLink({ type: "org", value: "A & B 100%" }).slice("/results".length))).toEqual({ ok: true, indicator: { type: "org", value: "A & B 100%" } });
  });

  it("survives a damaged link", () => {
    expect(readResultsHash("#%E0%A4%A").ok).toBe(false);
    expect(readResultsHash("").ok).toBe(false);
  });
});

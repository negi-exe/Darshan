import { describe, expect, it } from "vitest";
import { findPivots } from "../../src/client/lib/pivots";
import { describeWeek } from "../../src/client/pages/sources-page";

describe("the source health line", () => {
  const week = (requests: number, failures: number, rateLimited: number, averageMs = 1_240) => describeWeek({ week: { requests, failures, rateLimited, averageMs } });
  it("gives the share that failed with the count behind it", () => {
    expect(week(0, 0, 0, 0)).toBe("Not asked in the last seven days.");
    expect(week(1, 0, 0)).toBe("Asked 1 time in seven days, none failed. 1.2 seconds on average.");
    expect(week(40, 1, 1)).toBe("Asked 40 times in seven days, 2 failed (5%), 1 of them rate limited. 1.2 seconds on average.");
    expect(week(1_000, 1, 0)).toBe("Asked 1,000 times in seven days, 1 failed (under 1%). 1.2 seconds on average.");
  });
});

describe("links in scans and malware reports", () => {
  const links = (value: string) => findPivots(value, "urlscan", { type: "domain", value: "a.com" }).filter(({ indicator }) => indicator).map(({ text }) => text);
  it("takes a whole web address, or none of it", () => {
    expect(links("https://b.com/?action=show&x=1,2;3, 8.8.8.8, AS3, status 200")).toEqual(["https://b.com/?action=show&x=1,2;3", "8.8.8.8", "AS3"]);
    expect(links("(see https://b.com/x) or https://b.com/a_(b)")).toEqual(["https://b.com/x", "https://b.com/a_(b)"]);
    expect(links("https://b.com/?to=[email-removed]&x=1")).toEqual([]);
  });
});

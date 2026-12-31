import { describe, expect, it, vi } from "vitest";
import type { JsonAnswer, JsonRequest, SourceClient } from "../../src/worker/sources/http";
import { dns } from "../../src/worker/sources/dns";
import { SourceError, unavailable } from "../../src/worker/sources/types";
import captured from "./fixtures/dns.json";

type Answer = Record<string, unknown> | SourceError;

/** Answers by record type, in the shape from Cloudflare's documentation. */
const lookup = (answers: Record<string, Answer>, fallback: Answer = { Status: 0 }) => {
  const getJson = vi.fn(<T>({ url, schema }: JsonRequest<T>): Promise<JsonAnswer<T>> => {
    const answer = answers[new URL(url).searchParams.get("type") ?? ""] ?? fallback;
    return answer instanceof SourceError ? Promise.reject(answer) : Promise.resolve({ found: true, body: schema.parse(answer), url });
  });
  const client = { getJson } as unknown as SourceClient;
  return { getJson, result: dns.lookup({ type: "domain", value: "www.example.com" }, { client, now: () => new Date("2026-01-01T00:00:00Z") }) };
};
const records = (type: number, ...data: string[]) => ({ Status: 0, Answer: data.map((value) => ({ name: "www.example.com", type, TTL: 300, data: value })) });

describe("DNS", () => {
  it("asks for seven record types and gives each finding its own source", async () => {
    const { getJson, result } = lookup({ A: records(1, "192.0.2.1", "192.0.2.2"), MX: records(15, "10 mail.example.com.") });
    const answer = await result;
    if (answer.status !== "ok") throw new Error(answer.status);
    expect(getJson.mock.calls.map(([{ url }]) => new URL(url).searchParams.get("type"))).toEqual(["A", "AAAA", "MX", "NS", "TXT", "CAA", "SOA"]);
    expect(answer.findings.map(({ title, value }) => [title, value])).toEqual([["A", "192.0.2.1"], ["A", "192.0.2.2"], ["MX", "10 mail.example.com."]]);
    expect(answer.findings[2]).toMatchObject({
      sourceName: "Cloudflare DNS",
      sourceUrl: "https://cloudflare-dns.com/dns-query?name=www.example.com&type=MX",
      retrievedAt: "2026-01-01T00:00:00.000Z",
      raw: { type: 15, TTL: 300, data: "10 mail.example.com." },
    });
  });

  it("reads real answers", async () => {
    const { result } = lookup({
      A: captured["example.com A"], AAAA: captured["www.github.com AAAA"], CAA: captured["github.com CAA"], MX: captured["gmail.com MX"],
    });
    const answer = await result;
    if (answer.status !== "ok") throw new Error(answer.status);
    const values = (title: string) => answer.findings.filter((finding) => finding.title === title).map(({ value }) => value);
    expect(values("A")).toEqual(["172.66.147.243", "104.20.23.154"]);
    expect(values("CNAME")).toEqual(["github.com."]);
    expect(values("CAA")).toContain('0 issue "digicert.com"');
    expect(values("MX")).toHaveLength(5);
    expect(await lookup({}, captured["nonexistent-zz-9182.com A"]).result).toMatchObject({ status: "empty", notes: [expect.stringContaining("does not exist")] });
  });

  it("shows an alias once, though every query repeats it", async () => {
    const alias = { name: "www.example.com", type: 5, TTL: 300, data: "example.net." };
    const answer = await lookup({}, { Status: 0, Answer: [alias] }).result;
    expect(answer).toMatchObject({ status: "ok", findings: [{ title: "CNAME", value: "example.net." }] });
  });

  it("is empty only when every question was answered", async () => {
    expect(await lookup({}).result).toMatchObject({ status: "empty", warnings: [], notes: [] });
    await expect(lookup({ TXT: unavailable("Down.") }).result).rejects.toBeInstanceOf(SourceError);
  });

  it("says when the name does not exist", async () => {
    const answer = await lookup({}, { Status: 3 }).result;
    expect(answer).toMatchObject({ status: "empty", notes: [expect.stringContaining("does not exist")] });
  });

  it("reports part of an answer and what is missing", async () => {
    const answer = await lookup({ A: records(1, "192.0.2.1"), TXT: unavailable("Down."), CAA: { Status: 2 } }).result;
    expect(answer).toMatchObject({ status: "ok", warnings: ["TXT records could not be fetched. Down.", "CAA records could not be fetched. DNS error SERVFAIL."] });
  });

  it("fails when nothing answered, and prefers to say when it was rate limited", async () => {
    const limited = new SourceError({ status: "rate_limited", message: "Slow down.", retryAt: "2026-01-01T00:01:00.000Z" });
    await expect(lookup({}, { Status: 2 }).result).rejects.toMatchObject({ failure: { status: "unavailable" } });
    await expect(lookup({ SOA: limited }, unavailable("Down.")).result).rejects.toBe(limited);
  });
});

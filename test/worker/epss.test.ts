import { describe, expect, it } from "vitest";
import { epss } from "../../src/worker/sources/epss";
import type { JsonAnswer, JsonRequest, SourceClient } from "../../src/worker/sources/http";

const lookup = (data: unknown[]) => {
  const client = { getJson: <T>({ url, schema }: JsonRequest<T>): Promise<JsonAnswer<T>> => Promise.resolve({ found: true, body: schema.parse({ data }), url }) } as unknown as SourceClient;
  return epss.lookup({ type: "cve", value: "CVE-2024-3094" }, { client, now: () => new Date("2026-12-31T00:00:00Z") });
};

describe("EPSS", () => {
  it("gives the estimate with its date and source", async () => {
    const answer = await lookup([{ cve: "CVE-2024-3094", epss: "0.850210000", percentile: "0.998090000", date: "2026-12-30" }]);
    expect(answer).toMatchObject({ status: "ok", findings: [{ value: "85%", sourceUrl: "https://api.first.org/data/v1/epss?cve=CVE-2024-3094" }, { value: "Higher than 99.81% of them" }, { value: "2026-12-30" }] });
  });

  it("says when there is no estimate, and refuses an impossible one", async () => {
    expect(await lookup([])).toMatchObject({ status: "empty", findings: [] });
    await expect(lookup([{ cve: "CVE-2024-3094", epss: "7", percentile: "0", date: "2026-12-30" }])).rejects.toThrow();
  });
});

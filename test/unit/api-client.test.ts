import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { ApiError, apiAsk, apiGet, apiPost } from "../../src/client/lib/api";

const schema = z.object({ ok: z.boolean() });
const respond = (response: Response | Error) =>
  vi.spyOn(globalThis, "fetch").mockImplementation(() => (response instanceof Error ? Promise.reject(response) : Promise.resolve(response)));
const failure = async () => {
  const error: unknown = await apiGet("/api/x", schema).catch((e: unknown) => e);
  if (!(error instanceof ApiError)) throw new Error("expected an ApiError");
  return error;
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe("apiGet", () => {
  it("returns a checked body", async () => {
    respond(Response.json({ ok: true }));
    expect(await apiGet("/api/x", schema)).toEqual({ ok: true });
  });

  it("treats a redirect as signed out", async () => {
    const redirect = new Response(null);
    Object.defineProperty(redirect, "type", { value: "opaqueredirect" });
    respond(redirect);
    expect((await failure()).kind).toBe("signed_out");
  });

  it("treats 401 as signed out", async () => {
    respond(new Response("no", { status: 401 }));
    expect((await failure()).kind).toBe("signed_out");
  });

  it("keeps the server's message and request id", async () => {
    respond(Response.json({ error: { code: "x", message: "Broken.", requestId: "r1" } }, { status: 500 }));
    expect(await failure()).toMatchObject({ kind: "server", message: "Broken.", requestId: "r1" });
  });

  it("copes with an error that is not JSON", async () => {
    respond(new Response("<html>", { status: 429 }));
    expect(await failure()).toMatchObject({ kind: "refused" });
  });

  it("refuses an answer with the wrong shape", async () => {
    respond(Response.json({ ok: "yes" }));
    expect((await failure()).kind).toBe("unexpected_response");
  });

  it("reports a network failure as offline", async () => {
    respond(new TypeError("fetch failed"));
    expect((await failure()).kind).toBe("offline");
  });
});

describe("apiAsk", () => {
  it("sends the question in the body and checks the answer", async () => {
    const spy = respond(Response.json({ ok: true }));
    expect(await apiAsk("/api/x", { q: "secret" }, schema)).toEqual({ ok: true });
    expect(spy.mock.calls[0]?.[0]).toBe("/api/x");
    expect(spy.mock.calls[0]?.[1]).toMatchObject({ method: "POST", body: '{"q":"secret"}' });
  });
});

describe("apiPost", () => {
  it("accepts an answer with no body", async () => {
    const spy = respond(new Response(null, { status: 204 }));
    await apiPost("/api/x");
    expect(spy.mock.calls[0]?.[1]?.method).toBe("POST");
  });

  it("throws when the change was refused", async () => {
    respond(Response.json({ error: { code: "x", message: "No.", requestId: "r1" } }, { status: 403 }));
    await expect(apiPost("/api/x")).rejects.toMatchObject({ kind: "refused", message: "No." });
  });
});

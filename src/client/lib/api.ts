import type { z } from "zod";
import { apiErrorSchema } from "../../shared/api";

export type ApiFailure = "signed_out" | "offline" | "refused" | "server" | "unexpected_response";

export class ApiError extends Error {
  override readonly name = "ApiError";
  constructor(
    readonly kind: ApiFailure,
    message: string,
    readonly requestId?: string,
  ) {
    super(message);
  }
}

const SIGNED_OUT = "Your session has ended. Reload the page to sign in again.";

/** Reads from our own API and checks the shape of the answer. */
export async function apiGet<T>(path: `/api/${string}`, schema: z.ZodType<T>, signal?: AbortSignal): Promise<T> {
  let response: Response;
  try {
    // When a session ends, Access redirects to its login page. Following that from
    // fetch would fail with an unhelpful cross-origin error, so stop at the redirect.
    response = await fetch(path, { redirect: "manual", headers: { Accept: "application/json" }, signal: signal ?? null });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new ApiError("offline", "Darshan could not be reached. Check your connection and try again.");
  }
  if (response.type === "opaqueredirect" || response.status === 401) throw new ApiError("signed_out", SIGNED_OUT);

  const body: unknown = await response.json().catch(() => undefined);
  if (!response.ok) {
    const parsed = apiErrorSchema.safeParse(body);
    const kind = response.status < 500 ? "refused" : "server";
    if (!parsed.success) throw new ApiError(kind, `The server answered with status ${response.status}.`);
    throw new ApiError(kind, parsed.data.error.message, parsed.data.error.requestId);
  }
  const result = schema.safeParse(body);
  if (!result.success) {
    throw new ApiError("unexpected_response", "The server sent an answer this page does not understand. Reload to get the latest version.");
  }
  return result.data;
}

import { z } from "zod";
import { AI_SERVICES } from "../shared/map";
import type { Env } from "./env";

// Documentation: https://docs.mistral.ai/api/endpoint/chat
const MISTRAL_URL = "https://api.mistral.ai/v1/chat/completions";
const MISTRAL_MODEL = "mistral-small-latest";
/** Far below what a plan's monthly allowance covers. */
export const MISTRAL_DAILY_LIMIT = 100;
const MISTRAL_TIMEOUT_MS = 40_000;

// Documentation: https://developers.cloudflare.com/workers-ai/features/json-mode/
const CLOUDFLARE_MODEL = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";
/** About 7,000 of the 10,000 free neurons a day at most, so other use of the account still fits. */
export const CLOUDFLARE_DAILY_LIMIT = 20;

export interface Prompt {
  system: string;
  user: string;
  schema: Record<string, unknown>;
}
export type ModelAnswer =
  /** "note" says why the first choice did not answer. */
  | { ok: true; content: unknown; service: string; model: string; remainingToday: number; note: string | null }
  | { ok: false; status: 429 | 502 | 503; code: string; message: string };

/**
 * Pasting into a terminal can add invisible characters, or save only one of those and no key.
 * Returns null when what is left cannot be a key.
 */
function mistralKey(env: Env): string | null {
  const key = (env.MISTRAL_API_KEY ?? "").replace(/[^\x21-\x7e]/g, "");
  return key.length >= 16 ? key : null;
}
const hasMistral = (env: Env) => Boolean(env.MISTRAL_API_KEY?.trim());
/** Where questions go, first choice first. */
export const aiServices = (env: Env): string[] => [...(hasMistral(env) ? [AI_SERVICES.mistral] : []), ...(env.AI ? [AI_SERVICES.cloudflare] : [])];

/** Asks Mistral when a key is set, and Cloudflare when there is none or Mistral does not answer. */
export async function askModel(env: Env, prompt: Prompt, now: Date): Promise<ModelAnswer> {
  let note: string | null = null;
  const key = mistralKey(env);
  if (hasMistral(env) && key === null) {
    note = "The saved Mistral key is damaged or incomplete. Save it again with wrangler secret put.";
    console.error(JSON.stringify({ event: "mistral_failed", name: "unusable_key" }));
  } else if (key !== null) {
    const used = await count(env.DB, "ai-mistral", now);
    if (used !== null && used <= MISTRAL_DAILY_LIMIT) {
      const answer = await askMistral(key, prompt);
      if ("content" in answer) return { ok: true, ...answer, service: AI_SERVICES.mistral, remainingToday: MISTRAL_DAILY_LIMIT - used, note: null };
      note = answer.problem;
    } else {
      note = `Today’s ${MISTRAL_DAILY_LIMIT} questions to Mistral are used up.`;
    }
  }
  if (!env.AI) return note ? { ok: false, status: 502, code: "ai_unavailable", message: note } : { ok: false, status: 503, code: "ai_not_set_up", message: "No AI service is set up here." };
  const answer = await askCloudflare(env.AI, env.DB, prompt, now);
  return answer.ok ? { ...answer, note } : { ...answer, message: note ? `${note} ${answer.message}` : answer.message };
}

/** Counts before asking, and refuses when the count is unknown: the limits are what keep this free. */
async function count(db: D1Database, id: string, now: Date): Promise<number | null> {
  return db.prepare(
    `INSERT INTO source_usage (source_id, day, requests) VALUES (?, ?, 1)
     ON CONFLICT (source_id, day) DO UPDATE SET requests = requests + 1 RETURNING requests`,
  ).bind(id, now.toISOString().slice(0, 10)).first<number>("requests");
}

const mistralSchema = z.object({ model: z.string(), choices: z.array(z.object({ message: z.object({ content: z.string() }) })).min(1) });
// A 402 is the plan's allowance running out with pay-as-you-go turned off.
const MISTRAL_PROBLEMS: Readonly<Record<number, string>> = { 401: "Mistral refused the API key.", 402: "Mistral says the plan’s API allowance is used up or not included.", 429: "Mistral is limiting requests." };

async function askMistral(key: string, { system, user, schema }: Prompt): Promise<{ content: string; model: string } | { problem: string }> {
  try {
    const response = await fetch(MISTRAL_URL, {
      method: "POST",
      redirect: "manual",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        model: MISTRAL_MODEL, temperature: 0.2, max_tokens: 1_200,
        messages: [{ role: "system", content: system }, { role: "user", content: user }],
        response_format: { type: "json_schema", json_schema: { name: "answer", strict: true, schema } },
      }),
      signal: AbortSignal.timeout(MISTRAL_TIMEOUT_MS),
    });
    if (!response.ok) {
      await response.body?.cancel();
      // Only the status is logged: the body can quote the question.
      console.error(JSON.stringify({ event: "mistral_failed", status: response.status }));
      return { problem: MISTRAL_PROBLEMS[response.status] ?? `Mistral answered with status ${response.status}.` };
    }
    const answer = mistralSchema.safeParse(await response.json());
    const content = answer.data?.choices[0]?.message.content;
    return answer.success && content !== undefined ? { content, model: answer.data.model } : { problem: "Mistral’s answer could not be read." };
  } catch (error) {
    const name = error instanceof Error ? error.name : "unknown";
    console.error(JSON.stringify({ event: "mistral_failed", name }));
    return { problem: name === "TimeoutError" ? `Mistral did not answer within ${MISTRAL_TIMEOUT_MS / 1_000} seconds.` : "Mistral could not be reached." };
  }
}

async function askCloudflare(ai: NonNullable<Env["AI"]>, db: D1Database, { system, user, schema }: Prompt, now: Date): Promise<ModelAnswer> {
  const used = await count(db, "ai-briefing", now);
  if (used === null || used > CLOUDFLARE_DAILY_LIMIT) {
    return { ok: false, status: 429, code: "ai_limit", message: `Today’s ${CLOUDFLARE_DAILY_LIMIT} answers from Cloudflare are used up. The count resets at 00:00 UTC.` };
  }
  try {
    const output: unknown = await ai.run(CLOUDFLARE_MODEL, {
      messages: [{ role: "system", content: system }, { role: "user", content: user }],
      response_format: { type: "json_schema", json_schema: schema },
      max_tokens: 1_200,
      temperature: 0.2,
    });
    const content = z.object({ response: z.unknown() }).safeParse(output).data?.response;
    return { ok: true, content, service: AI_SERVICES.cloudflare, model: CLOUDFLARE_MODEL, remainingToday: CLOUDFLARE_DAILY_LIMIT - used, note: null };
  } catch (error) {
    // Only the code is logged: the message can quote the input.
    const code = /\b(3036|3040|5035)\b/.exec(error instanceof Error ? error.message : "")?.[0] ?? "other";
    console.error(JSON.stringify({ event: "briefing_failed", code }));
    if (code === "3036") return { ok: false, status: 429, code: "ai_allowance_used", message: "Today’s free Cloudflare AI allowance is used up. It resets at 00:00 UTC." };
    return { ok: false, status: 502, code: "ai_unavailable", message: import.meta.env.DEV ? "Cloudflare’s AI did not answer. It works only on the deployed site." : "Cloudflare’s AI did not answer. Try again in a minute." };
  }
}

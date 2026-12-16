import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import type { z } from "zod";

/**
 * Claude is optional. Without ANTHROPIC_API_KEY every AI feature falls back to
 * plain text extraction and rule-based search and matching, and says so.
 */
export function aiEnabled() {
  return Boolean(process.env.ANTHROPIC_API_KEY?.trim());
}

/** Model used for every AI feature. Override with ANTHROPIC_MODEL. */
export const AI_MODEL = process.env.ANTHROPIC_MODEL?.trim() || "claude-opus-5-5";

let client: Anthropic | null = null;
function getClient() {
  if (!client) client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, maxRetries: 2, timeout: 120_000 });
  return client;
}

export class AiError extends Error {}

/** Rules every prompt shares: fairness and no invented facts. */
export const FAIRNESS_RULES = `Rules that always apply:
- Never invent facts. If something is not stated, leave it empty or null.
- Do not record, infer or use protected or sensitive characteristics: age or date of birth, gender, marital or family status, religion, caste, community, nationality or ethnicity, health or disability, photo or appearance, political views. Ignore them if they appear.
- You support people who make hiring decisions. You never reject or rule anyone out.`;

type Content = Anthropic.Beta.BetaContentBlockParam[];

/** One structured-output call. Throws AiError with a message a recruiter can read. */
export async function structuredCall<T extends z.ZodType>(opts: {
  schema: T;
  system: string;
  content: Content;
  effort?: "low" | "medium" | "high";
  maxTokens?: number;
}): Promise<z.infer<T>> {
  if (!aiEnabled()) throw new AiError("AI is not set up: add ANTHROPIC_API_KEY.");
  try {
    const response = await getClient().beta.messages.parse({
      model: AI_MODEL,
      max_tokens: opts.maxTokens ?? 16000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: opts.effort ?? "medium", format: betaZodOutputFormat(opts.schema) },
      system: [{ type: "text", text: opts.system, cache_control: { type: "ephemeral" } }],
      messages: [{ role: "user", content: opts.content }],
    });
    if (response.stop_reason === "refusal") throw new AiError("The AI declined to process this request.");
    if (response.stop_reason === "max_tokens") throw new AiError("The AI response was cut off. Try again.");
    if (!response.parsed_output) throw new AiError("The AI returned an answer that could not be read.");
    return response.parsed_output as z.infer<T>;
  } catch (error) {
    if (error instanceof AiError) throw error;
    if (error instanceof Anthropic.AuthenticationError) throw new AiError("The Anthropic API key was rejected. Check ANTHROPIC_API_KEY.");
    if (error instanceof Anthropic.RateLimitError) throw new AiError("The AI service is busy (rate limit). Try again in a minute.");
    if (error instanceof Anthropic.BadRequestError) throw new AiError(`The AI request was not accepted: ${error.message}`);
    if (error instanceof Anthropic.APIError) throw new AiError(`AI service error (${error.status ?? "network"}). Try again.`);
    throw new AiError(error instanceof Error ? error.message : "Unknown AI error.");
  }
}

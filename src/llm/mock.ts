import type { LLMProvider, CompletionParams, CompletionResult } from "./provider";
import { estimateTokens } from "../guards/cost";

/**
 * Deterministic provider used for tests and for the zero-key demo.
 * It returns valid JSON derived from the input so the whole pipeline runs offline.
 */
export class MockProvider implements LLMProvider {
  readonly name = "mock";

  async complete(params: CompletionParams): Promise<CompletionResult> {
    // The pipeline wraps user input in <user_data> tags. Summarize the inner content,
    // not the wrapper boilerplate.
    const inner = params.user.match(/<user_data>\n([\s\S]*?)\n<\/user_data>/);
    const content = (inner?.[1] ?? params.user).trim();
    const text = content.toLowerCase();
    const negative = /(refund|broken|angry|terrible|cancel|worst|late|damaged)/.test(text);
    const positive = /(love|great|thank|awesome|perfect|amazing)/.test(text);
    const urgent = /(urgent|asap|now|immediately|down|emergency)/.test(text);

    const obj = {
      category: negative ? "complaint" : "question",
      sentiment: negative ? "negative" : positive ? "positive" : "neutral",
      priority: urgent ? "high" : negative ? "medium" : "low",
      summary: content.replace(/\s+/g, " ").slice(0, 120) || "empty message",
    };

    const json = JSON.stringify(obj);
    return {
      text: json,
      usage: {
        inputTokens: estimateTokens(params.system + params.user),
        outputTokens: estimateTokens(json),
      },
    };
  }
}

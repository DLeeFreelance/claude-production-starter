export interface CompletionParams {
  system: string;
  user: string;
  model: string;
  maxOutputTokens: number;
}

export interface CompletionResult {
  text: string;
  usage: { inputTokens: number; outputTokens: number };
}

/**
 * The whole app depends on this interface, not on a vendor SDK.
 * Swap Anthropic for OpenAI, a local model, or a mock without touching the pipeline.
 */
export interface LLMProvider {
  readonly name: string;
  complete(params: CompletionParams): Promise<CompletionResult>;
}

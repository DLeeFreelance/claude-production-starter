import { z } from "zod";

/** The contract the model must satisfy. Anything off-schema is rejected, not guessed at. */
export const TicketSchema = z.object({
  category: z.enum(["question", "complaint", "request", "feedback", "other"]),
  sentiment: z.enum(["positive", "neutral", "negative"]),
  priority: z.enum(["low", "medium", "high"]),
  summary: z.string().min(1).max(200),
});

export type Ticket = z.infer<typeof TicketSchema>;

export type ValidationOutcome =
  | { ok: true; data: Ticket }
  | { ok: false; error: string };

/**
 * Scan `raw` for the first *balanced* JSON object and parse it. The scan matches
 * braces while tracking string literals and escapes, so a "}" inside a string
 * value does not end the object early, and anything after the object (trailing
 * prose, a second object) is ignored. Returns undefined when no balanced object
 * exists; a balanced-but-malformed slice still throws from JSON.parse.
 */
function firstBalancedObject(raw: string): unknown | undefined {
  const start = raw.indexOf("{");
  if (start === -1) return undefined;
  let depth = 0;
  let inString = false;
  for (let i = start; i < raw.length; i++) {
    const ch = raw[i];
    if (inString) {
      if (ch === "\\") i += 1; // skip the escaped character
      else if (ch === '"') inString = false;
    } else if (ch === '"') {
      inString = true;
    } else if (ch === "{") {
      depth += 1;
    } else if (ch === "}") {
      depth -= 1;
      if (depth === 0) return JSON.parse(raw.slice(start, i + 1));
    }
  }
  return undefined;
}

/**
 * Pull the first balanced JSON object out of a model response, tolerating code
 * fences and stray prose. The first fenced block is preferred (models usually put
 * the answer there), but a fence that contains no JSON does not end the search:
 * the full text is scanned as a fallback, so prose fences before the object do
 * not break extraction.
 */
export function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) {
    const fromFence = firstBalancedObject(fenced[1]!);
    if (fromFence !== undefined) return fromFence;
  }
  const fromText = firstBalancedObject(text);
  if (fromText !== undefined) return fromText;
  throw new Error("no JSON object found in model output");
}

export function validateTicket(text: string): ValidationOutcome {
  try {
    const parsed = extractJson(text);
    const result = TicketSchema.safeParse(parsed);
    if (result.success) return { ok: true, data: result.data };
    const error = result.error.issues
      .map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`)
      .join("; ");
    return { ok: false, error };
  } catch (err) {
    return { ok: false, error: (err as Error).message };
  }
}

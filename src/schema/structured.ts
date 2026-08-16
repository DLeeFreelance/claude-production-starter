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

/** Pull the first JSON object out of a model response, tolerating code fences and stray prose. */
export function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const raw = fenced?.[1] ?? text;
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start === -1 || end === -1 || end < start) {
    throw new Error("no JSON object found in model output");
  }
  return JSON.parse(raw.slice(start, end + 1));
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

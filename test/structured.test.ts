import { describe, it, expect } from "vitest";
import { validateTicket, extractJson } from "../src/schema/structured";

const good = JSON.stringify({
  category: "complaint",
  sentiment: "negative",
  priority: "high",
  summary: "order arrived late",
});

describe("validateTicket", () => {
  it("accepts a valid object", () => {
    const result = validateTicket(good);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.data.category).toBe("complaint");
  });

  it("accepts JSON wrapped in code fences and prose", () => {
    const result = validateTicket("Sure, here is the classification:\n```json\n" + good + "\n```");
    expect(result.ok).toBe(true);
  });

  it("rejects an invalid enum value", () => {
    const bad = JSON.stringify({ category: "urgent", sentiment: "negative", priority: "high", summary: "x" });
    expect(validateTicket(bad).ok).toBe(false);
  });

  it("rejects non-JSON output", () => {
    expect(validateTicket("I cannot help with that.").ok).toBe(false);
  });
});

describe("extractJson", () => {
  it("throws when no object is present", () => {
    expect(() => extractJson("no json here")).toThrow();
  });

  it("ignores trailing prose containing a stray closing brace", () => {
    expect(extractJson('{"a":1} hope that helps! (stray brace: })')).toEqual({ a: 1 });
  });

  it("takes the first object when a second one follows", () => {
    expect(extractJson('{"a":1}{"b":2}')).toEqual({ a: 1 });
  });

  it("does not end early on a } inside a string value", () => {
    expect(extractJson('{"a":"has } inside","b":2}')).toEqual({ a: "has } inside", b: 2 });
  });

  it("handles escaped quotes inside string values", () => {
    expect(extractJson('{"a":"quote \\" then } brace"} tail }')).toEqual({ a: 'quote " then } brace' });
  });

  it("throws on an unterminated object", () => {
    expect(() => extractJson('{"a":1')).toThrow();
  });

  it("falls back to the full text when the first fence contains no JSON", () => {
    const text = "```note\nThinking out loud, no data in this fence.\n```\nFinal answer:\n" + '{"a":1}';
    expect(extractJson(text)).toEqual({ a: 1 });
  });

  it("extracts a ticket that follows a no-JSON fenced block", () => {
    const result = validateTicket("```note\nreasoning only, no data\n```\n" + good);
    expect(result.ok).toBe(true);
  });

  it("validates a ticket followed by prose that contains a brace", () => {
    const result = validateTicket(good + "\nAnything else I can do? :}");
    expect(result.ok).toBe(true);
  });
});

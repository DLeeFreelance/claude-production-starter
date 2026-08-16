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
});

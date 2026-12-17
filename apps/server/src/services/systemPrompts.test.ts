import { describe, expect, it } from "vitest";
import { SYSTEM_PROMPT_NAMES } from "../constants/systemPrompts.ts";
import { expandIncludes, fillTemplate, loadSystemPrompt } from "./systemPrompts.ts";

describe("fillTemplate", () => {
  it("fills placeholders and strips human notes", () => {
    expect(fillTemplate("<!-- note -->\nHi {{ name }}!", { name: "Ada" })).toBe("Hi Ada!");
  });

  it("throws on a missing value so typos surface", () => {
    expect(() => fillTemplate("{{missing}}")).toThrow(/missing/);
  });
});

describe("loadSystemPrompt", () => {
  it("reads the Blender agent prompt from system_prompts/", () => {
    expect(loadSystemPrompt("blender_agent")).toContain("Blender");
  });

  it("pulls the shared looks list into the Blender agent prompt", () => {
    const prompt = loadSystemPrompt("blender_agent");
    expect(prompt).toContain("Low poly");
    expect(prompt).not.toContain("{{>");
  });

  it("loads prompt_assist with all expected variables", () => {
    const prompt = loadSystemPrompt("prompt_assist", {
      prompt: "cozy lantern shop",
      model_name: "Hassaku XL",
      model_family: "Illustrious",
      base_model: "Illustrious",
      trained_words: "anime",
      usage_notes: "Euler a",
      recommended_settings: "Sampler: Euler a · Steps: 28",
      examples: "None",
      current_positive: "None",
      current_negative: "None",
    });
    expect(prompt).toContain("Hassaku XL");
    expect(prompt).toContain("Illustrious");
  });

  it("covers all registered system prompt files", () => {
    expect(SYSTEM_PROMPT_NAMES).toContain("prompt_assist");
  });
});

describe("expandIncludes", () => {
  it("throws on an unknown include so typos surface", () => {
    expect(() => expandIncludes("{{> no_such_file}}")).toThrow(/no_such_file/);
  });
});

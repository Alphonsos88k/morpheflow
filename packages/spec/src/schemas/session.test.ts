import { describe, expect, it } from "vitest";
import { STEP_DEFS } from "../constants/steps.ts";
import { SessionSchema, createSession } from "./session.ts";

describe("createSession", () => {
  it("produces a valid session with default step toggles", () => {
    const session = createSession("tiger man");
    expect(SessionSchema.parse(session)).toEqual(session);
    expect(session.scene.prompt).toBe("tiger man");
    for (const step of STEP_DEFS) expect(session.steps[step.id].enabled).toBe(step.defaultOn);
  });

  it("loads older Stage 2 sessions by filling defaults for Stage 3 fields", () => {
    const base = createSession("red cube");
    const legacy = {
      version: 1,
      id: base.id,
      createdAt: base.createdAt,
      updatedAt: base.updatedAt,
      scene: {
        version: 0,
        id: base.scene.id,
        prompt: "red cube",
        style: { label: "voxel" },
        comfy: { positive: "red cube", negative: "blurry" },
      },
      steps: base.steps,
      currentStep: "prompt",
      results: {
        comfyImages: [],
        buildSteps: [],
        buildText: "",
        blendVersions: [],
      },
      usage: [],
    };
    const parsed = SessionSchema.parse(legacy);
    expect(parsed.maxReachedStep).toBe(0);
    expect(parsed.scene.modelFamily).toBe("SDXL");
    expect(parsed.scene.palette).toEqual([]);
    expect(parsed.scene.style?.rules).toEqual([]);
    expect(parsed.scene.comfy?.loras).toEqual([]);
    expect(parsed.results.clarifyQuestions).toEqual([]);
    expect(parsed.results.clarifySuggestions).toEqual([]);
    expect(parsed.results.clarifyAnswers).toEqual({});
    expect(parsed.results.buildPlan).toBe("");
    expect(parsed.results.buildPlanApproved).toBe(false);
    expect(parsed.results.autoApprovePlan).toBe(false);
    expect(parsed.results.viewportScreenshot).toBeNull();
    expect(parsed.results.iterations).toEqual([]);
    expect(parsed.results.iterateSuggestions).toEqual([]);
  });
});

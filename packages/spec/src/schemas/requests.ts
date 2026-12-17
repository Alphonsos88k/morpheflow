import { z } from "zod";
import { MODEL_FAMILIES } from "../constants/models.ts";
import { LoraSpecSchema, SceneSpecSchema } from "./sceneSpec.ts";

const NonEmptyString = z.string().trim().min(1);

/** Body of POST /api/workflow/clarify. */
export const ClarifyRequestSchema = z.object({
  prompt: NonEmptyString,
  modelFamily: z.enum(MODEL_FAMILIES).default("SDXL"),
});
export type ClarifyRequest = z.infer<typeof ClarifyRequestSchema>;

/** Body of POST /api/workflow/enhance. */
export const EnhanceRequestSchema = z.object({
  prompt: NonEmptyString,
  answers: z.array(z.object({ question: z.string(), answer: z.string() })).default([]),
  modelFamily: z.enum(MODEL_FAMILIES).default("SDXL"),
});
export type EnhanceRequest = z.infer<typeof EnhanceRequestSchema>;

/** Body of POST /api/workflow/plan. */
export const BuildPlanRequestSchema = z
  .object({
    scene: SceneSpecSchema,
  })
  .refine((data) => data.scene.prompt.trim().length > 0, {
    message: "Scene prompt cannot be empty.",
    path: ["scene", "prompt"],
  });
export type BuildPlanRequest = z.infer<typeof BuildPlanRequestSchema>;

/** Body of POST /api/workflow/suggestions. */
export const SuggestionsRequestSchema = z.object({
  sceneSummary: NonEmptyString,
  recentEdits: z.array(z.string()).default([]),
});
export type SuggestionsRequest = z.infer<typeof SuggestionsRequestSchema>;

/** Body of POST /api/workflow/prompt-assist. */
export const PromptAssistRequestSchema = z.object({
  prompt: NonEmptyString,
  customCheckpoint: NonEmptyString,
  modelFamily: z.enum(MODEL_FAMILIES).default("SDXL"),
  currentPositive: z.string().default(""),
  currentNegative: z.string().default(""),
});
/** Validated request payload for POST /api/workflow/prompt-assist. */
export type PromptAssistRequest = z.infer<typeof PromptAssistRequestSchema>;

/** Body of POST /api/comfy/generate. */
export const ComfyGenerateRequestSchema = z.object({
  positive: NonEmptyString,
  negative: z.string().default(""),
  loras: z.array(LoraSpecSchema).default([]),
  checkpoint: z.string().optional(),
});
export type ComfyGenerateRequest = z.infer<typeof ComfyGenerateRequestSchema>;

/** Body of POST /api/blender/run. */
export const BlenderRunRequestSchema = z.object({
  prompt: NonEmptyString,
  /** Session the run belongs to; its folder gets the .blend backup. */
  sessionId: NonEmptyString,
  scene: SceneSpecSchema.optional(),
  buildPlan: z.string().optional(),
  mode: z.enum(["build", "iterate"]).default("build"),
});
export type BlenderRunRequest = z.infer<typeof BlenderRunRequestSchema>;

/** Body of POST /api/blender/undo. */
export const BlenderUndoRequestSchema = z.object({
  sessionId: NonEmptyString,
});
export type BlenderUndoRequest = z.infer<typeof BlenderUndoRequestSchema>;

/** Body of POST /api/system/pick-path: open a native dialog on this PC. */
export const PickPathRequestSchema = z.object({
  /** "file" = open existing (import), "save" = save as (export), "folder" = pick a folder. */
  kind: z.enum(["file", "save", "folder"]),
  /** Dialog title. */
  title: z.string().default("Select"),
  /** Windows filter string, e.g. "Programs (*.exe)|*.exe|All files (*.*)|*.*". Files only. */
  filter: z.string().default("All files (*.*)|*.*"),
  /** Where the dialog starts (a file or folder path); may be empty. */
  initialPath: z.string().default(""),
});
export type PickPathRequest = z.infer<typeof PickPathRequestSchema>;

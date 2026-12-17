import { z } from "zod";
import { MODEL_FAMILIES } from "../constants/models.ts";

/** One LoRA add-on and its strength (0.0–1.0 typical, up to 2.0 in advanced mode). */
export const LoraSpecSchema = z.object({
  name: z.string().min(1),
  strength: z.number().min(0).max(2),
});
export type LoraSpec = z.infer<typeof LoraSpecSchema>;

/**
 * Scene Spec v0: the shared "save file" every step reads and writes (designs.md §3.3).
 * New fields are optional or defaulted so earlier saved sessions still load cleanly.
 */
export const SceneSpecSchema = z.object({
  version: z.literal(0),
  id: z.string(),
  prompt: z.string(),
  modelFamily: z.enum(MODEL_FAMILIES).default("SDXL"),
  /** Custom or distilled checkpoint filename when using 3rd-party model discovery (e.g. Stability Matrix). */
  customCheckpoint: z.string().optional(),
  subject: z.string().optional(),
  style: z.object({ label: z.string(), rules: z.array(z.string()).default([]) }).optional(),
  environment: z.string().optional(),
  camera: z.string().optional(),
  lighting: z.string().optional(),
  palette: z.array(z.string()).default([]),
  comfy: z
    .object({
      positive: z.string(),
      negative: z.string(),
      loras: z.array(LoraSpecSchema).default([]),
    })
    .optional(),
});
export type SceneSpec = z.infer<typeof SceneSpecSchema>;

/**
 * Creates an empty Scene Spec for a new session.
 * @param prompt - The user's raw idea.
 * @returns Initialized Scene Spec v0.
 */
export function createSceneSpec(prompt: string): SceneSpec {
  return { version: 0, id: crypto.randomUUID(), prompt, modelFamily: "SDXL", palette: [] };
}

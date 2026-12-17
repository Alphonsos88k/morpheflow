import type { LoraSpec, Settings } from "@morpheflow/spec";
import { AppError } from "../lib/errors.ts";

/** A ComfyUI workflow in API format: node ID → node. */
export type ComfyWorkflow = Record<string, { class_type: string; inputs: Record<string, unknown> }>;

/**
 * Splits a prompt on standalone `BREAK` keywords into separate conditioning chunks (designs.md §3.5),
 * trimming stray separator punctuation between consecutive `BREAK` tokens.
 * @param prompt - Positive prompt text.
 * @returns Non-empty prompt chunks.
 */
export function splitBreakChunks(prompt: string): string[] {
  return prompt
    .split(/\s*\bBREAK\b\s*/)
    .map((chunk) => chunk.replace(/^[,;\s]+|[,;\s]+$/g, ""))
    .filter(Boolean);
}

function getNode(workflow: ComfyWorkflow, id: string) {
  const found = workflow[id];
  if (!found) {
    throw new AppError(
      `Workflow template has no node "${id}" (check Settings → ComfyUI node map).`,
    );
  }
  return found;
}

function applyCheckpointValue(
  workflow: ComfyWorkflow,
  nodeId: string,
  checkpoint: string,
): boolean {
  const node = getNode(workflow, nodeId);
  const usesUnet = "unet_name" in node.inputs || /unet/i.test(node.class_type);
  if (usesUnet) {
    node.inputs.unet_name = checkpoint;
    return false;
  }
  if (/\.gguf$/i.test(checkpoint)) {
    throw new AppError(
      `Selected model "${checkpoint}" is a GGUF diffusion model and requires a UNETLoader/UnetLoaderGGUF workflow template in Settings → ComfyUI.`,
      400,
    );
  }
  node.inputs.ckpt_name = checkpoint;
  return true;
}

function injectLoras(
  workflow: ComfyWorkflow,
  nodeMap: Settings["comfy"]["nodeMap"],
  loras: LoraSpec[],
  hasClipOutput: boolean,
): void {
  const active = loras.filter((l) => l.strength > 0);
  if (active.length === 0) return;
  let modelRef: [string, number] = [nodeMap.checkpoint, 0];
  let clipRef = (getNode(workflow, nodeMap.positive).inputs.clip ?? [nodeMap.checkpoint, 1]) as [
    string,
    number,
  ];

  active.forEach((lora, i) => {
    const id = `lora_${i + 1}`;
    workflow[id] = hasClipOutput
      ? {
          class_type: "LoraLoader",
          inputs: {
            lora_name: lora.name,
            strength_model: lora.strength,
            strength_clip: lora.strength,
            model: modelRef,
            clip: clipRef,
          },
        }
      : {
          class_type: "LoraLoaderModelOnly",
          inputs: { lora_name: lora.name, strength_model: lora.strength, model: modelRef },
        };
    modelRef = [id, 0];
    if (hasClipOutput) clipRef = [id, 1];
  });
  getNode(workflow, nodeMap.sampler).inputs.model = modelRef;
  if (hasClipOutput) {
    getNode(workflow, nodeMap.positive).inputs.clip = clipRef;
    getNode(workflow, nodeMap.negative).inputs.clip = clipRef;
  }
}

function applyPositiveChunks(
  workflow: ComfyWorkflow,
  nodeMap: Settings["comfy"]["nodeMap"],
  positive: string,
): void {
  const chunks = splitBreakChunks(positive);
  const positiveInputs = getNode(workflow, nodeMap.positive).inputs;
  if (chunks.length <= 1) {
    positiveInputs.text = chunks[0] ?? "";
    return;
  }
  positiveInputs.text = chunks[0];
  const clipInput = positiveInputs.clip ?? [nodeMap.checkpoint, 1];
  let prevCond: [string, number] = [nodeMap.positive, 0];
  for (let i = 1; i < chunks.length; i++) {
    const encId = `break_pos_${i}`;
    const concatId = `break_concat_${i}`;
    workflow[encId] = {
      class_type: "CLIPTextEncode",
      inputs: { text: chunks[i], clip: clipInput },
    };
    workflow[concatId] = {
      class_type: "ConditioningConcat",
      inputs: { conditioning_to: prevCond, conditioning_from: [encId, 0] },
    };
    prevCond = [concatId, 0];
  }
  getNode(workflow, nodeMap.sampler).inputs.positive = prevCond;
}

/**
 * Returns a copy of a workflow template with prompts, seed, checkpoint, LoRAs, and BREAK chunks wired up.
 * @param template - API-format workflow (not modified).
 * @param nodeMap - Which node IDs hold each value (Settings → ComfyUI).
 * @param values - Prompt strings, seed, checkpoint, and LoRA strengths.
 * @returns Populated workflow ready for `POST /prompt`.
 * @throws AppError when the template lacks a mapped node or uses an incompatible GGUF template.
 */
export function fillWorkflow(
  template: ComfyWorkflow,
  nodeMap: Settings["comfy"]["nodeMap"],
  values: {
    positive: string;
    negative: string;
    seed: number;
    checkpoint: string;
    loras?: LoraSpec[];
  },
): ComfyWorkflow {
  const workflow = structuredClone(template);
  getNode(workflow, nodeMap.negative).inputs.text = values.negative;
  getNode(workflow, nodeMap.sampler).inputs.seed = values.seed;
  const hasClipOutput = applyCheckpointValue(workflow, nodeMap.checkpoint, values.checkpoint);
  injectLoras(workflow, nodeMap, values.loras ?? [], hasClipOutput);
  applyPositiveChunks(workflow, nodeMap, values.positive);
  return workflow;
}

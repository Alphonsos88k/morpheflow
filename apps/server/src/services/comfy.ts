import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import type { ComfyGenerateRequest, LoraSpec, ServiceState, Settings } from "@morpheflow/spec";
import { DESKTOP_EXE_CANDIDATES, PORTABLE_LAUNCH_SCRIPTS } from "../constants/comfy.ts";
import {
  COMFY_GENERATE_TIMEOUT_MS as GENERATE_TIMEOUT_MS,
  COMFY_POLL_INTERVAL_MS as POLL_INTERVAL_MS,
  COMFY_STARTUP_GRACE_MS as STARTUP_GRACE_MS,
  HEALTH_CHECK_TIMEOUT_MS,
} from "../constants/timeouts.ts";
import { AppError } from "../lib/errors.ts";
import { fetchJson } from "../lib/fetchJson.ts";
import { launchDetached } from "../lib/launch.ts";
import { fromRoot } from "../lib/paths.ts";
import { getSettings } from "./settingsStore.ts";

/** A ComfyUI workflow in API format: node ID → node. */
export type ComfyWorkflow = Record<string, { class_type: string; inputs: Record<string, unknown> }>;

interface ComfyImageRef {
  filename: string;
  subfolder: string;
  type: string;
}

type ComfyHistory = Record<string, { outputs: Record<string, { images?: ComfyImageRef[] }> }>;

let launchedAt = 0;

const baseUrl = () => getSettings().comfy.url.replace(/\/$/, "");

/**
 * Checks whether ComfyUI is reachable right now.
 * @returns Service connection status (`up`, `starting`, or `down`).
 */
export async function comfyStatus(): Promise<ServiceState> {
  try {
    await fetchJson(`${baseUrl()}/system_stats`, {}, HEALTH_CHECK_TIMEOUT_MS);
    launchedAt = 0;
    return "up";
  } catch {
    return Date.now() - launchedAt < STARTUP_GRACE_MS ? "starting" : "down";
  }
}

/** How to start ComfyUI: a shell command + the folder to run it in. */
interface LaunchPlan {
  command: string;
  cwd: string;
}

/**
 * Works out how to start ComfyUI, in order:
 * 1. the launch command from Settings,
 * 2. a portable install's run_*.bat in the ComfyUI folder,
 * 3. a git install's main.py in the ComfyUI folder,
 * 4. the ComfyUI Desktop app in its default location.
 * @returns The plan, or null if no ComfyUI install was found.
 */
export function findComfyLaunch(): LaunchPlan | null {
  const { launchCommand, workingDir } = getSettings().comfy;
  if (launchCommand) return { command: launchCommand, cwd: workingDir };
  if (workingDir) {
    const script = PORTABLE_LAUNCH_SCRIPTS.find((s) => fs.existsSync(path.join(workingDir, s)));
    if (script) return { command: script, cwd: workingDir };
    if (fs.existsSync(path.join(workingDir, "main.py")))
      return { command: "python main.py", cwd: workingDir };
  }
  const desktop = DESKTOP_EXE_CANDIDATES.find((exe) => fs.existsSync(exe));
  return desktop ? { command: `"${desktop}"`, cwd: path.dirname(desktop) } : null;
}

/** Starts ComfyUI (see `findComfyLaunch`), unless it's already running. */
export async function launchComfy(): Promise<void> {
  if ((await comfyStatus()) !== "down") return; // up, or already starting: never launch twice
  const plan = findComfyLaunch();
  if (!plan) {
    throw new AppError(
      "No ComfyUI install found. Install ComfyUI (portable or Desktop), then set its folder in Settings → ComfyUI.",
    );
  }
  launchDetached(plan.command, [], plan.cwd);
  launchedAt = Date.now();
}

/**
 * Installed LoRA filenames from ComfyUI's `LoraLoader` node info.
 * @returns Array of LoRA filenames, or empty when ComfyUI is unreachable or malformed.
 */
export async function listComfyLoras(): Promise<string[]> {
  try {
    const info = await fetchJson<
      Record<string, { input?: { required?: { lora_name?: [unknown[]] } } }>
    >(`${baseUrl()}/object_info/LoraLoader`, {}, HEALTH_CHECK_TIMEOUT_MS);
    const list = info.LoraLoader?.input?.required?.lora_name?.[0];
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

/** Checkpoint to use: the one in Settings, or the first one ComfyUI has installed. */
async function pickCheckpoint(): Promise<string> {
  const configured = getSettings().comfy.checkpoint;
  if (configured) return configured;
  const info = await fetchJson<
    Record<string, { input?: { required?: { ckpt_name?: [string[]] } } }>
  >(`${baseUrl()}/object_info/CheckpointLoaderSimple`);
  const first = info.CheckpointLoaderSimple?.input?.required?.ckpt_name?.[0]?.[0];
  if (!first) throw new AppError("ComfyUI has no checkpoints installed.");
  return first;
}

/**
 * Loads the workflow template and fills in prompts, seed, checkpoint, and LoRAs.
 * @param request - Positive/negative prompt text and LoRA selections.
 */
async function buildWorkflow(request: ComfyGenerateRequest): Promise<ComfyWorkflow> {
  const { workflowTemplate, nodeMap } = getSettings().comfy;
  const template = JSON.parse(fs.readFileSync(fromRoot(workflowTemplate), "utf8")) as ComfyWorkflow;
  return fillWorkflow(template, nodeMap, {
    positive: request.positive,
    negative: request.negative,
    loras: request.loras,
    seed: Math.floor(Math.random() * 2 ** 32),
    checkpoint: await pickCheckpoint(),
  });
}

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

/** Returns a mapped node's `inputs` object or throws a clear Settings error. */
function getNodeInputs(workflow: ComfyWorkflow, id: string): Record<string, unknown> {
  const found = workflow[id];
  if (!found) {
    throw new AppError(
      `Workflow template has no node "${id}" (check Settings → ComfyUI node map).`,
    );
  }
  return found.inputs;
}

/** Chains `LoraLoader` nodes after the checkpoint so positive/negative encoders and sampler use them. */
function injectLoras(
  workflow: ComfyWorkflow,
  nodeMap: Settings["comfy"]["nodeMap"],
  loras: LoraSpec[],
): void {
  const active = loras.filter((l) => l.strength > 0);
  if (active.length === 0) return;
  let modelRef: [string, number] = [nodeMap.checkpoint, 0];
  let clipRef: [string, number] = [nodeMap.checkpoint, 1];
  active.forEach((lora, i) => {
    const id = `lora_${i + 1}`;
    workflow[id] = {
      class_type: "LoraLoader",
      inputs: {
        lora_name: lora.name,
        strength_model: lora.strength,
        strength_clip: lora.strength,
        model: modelRef,
        clip: clipRef,
      },
    };
    modelRef = [id, 0];
    clipRef = [id, 1];
  });
  getNodeInputs(workflow, nodeMap.sampler).model = modelRef;
  getNodeInputs(workflow, nodeMap.positive).clip = clipRef;
  getNodeInputs(workflow, nodeMap.negative).clip = clipRef;
}

/** Encodes `BREAK` segments into separate `CLIPTextEncode` nodes chained via `ConditioningConcat`. */
function applyPositiveChunks(
  workflow: ComfyWorkflow,
  nodeMap: Settings["comfy"]["nodeMap"],
  positive: string,
): void {
  const chunks = splitBreakChunks(positive);
  const positiveInputs = getNodeInputs(workflow, nodeMap.positive);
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
  getNodeInputs(workflow, nodeMap.sampler).positive = prevCond;
}

/**
 * Returns a copy of a workflow template with prompts, seed, checkpoint, LoRAs, and BREAK chunks wired up.
 * @param template - API-format workflow (not modified).
 * @param nodeMap - Which node IDs hold each value (Settings → ComfyUI).
 * @param values - What to put in them.
 * @returns Populated workflow ready for `POST /prompt`.
 * @throws AppError when the template lacks a mapped node.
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
  getNodeInputs(workflow, nodeMap.negative).text = values.negative;
  getNodeInputs(workflow, nodeMap.sampler).seed = values.seed;
  getNodeInputs(workflow, nodeMap.checkpoint).ckpt_name = values.checkpoint;
  injectLoras(workflow, nodeMap, values.loras ?? []);
  applyPositiveChunks(workflow, nodeMap, values.positive);
  return workflow;
}

/**
 * Queues one generation and waits for it to finish.
 * @param request - Positive/negative prompt text and LoRA selections.
 * @returns Backend URLs of the generated images.
 */
export async function generateImages(request: ComfyGenerateRequest): Promise<string[]> {
  if ((await comfyStatus()) !== "up") throw new AppError("ComfyUI isn't running.", 503);
  const workflow = await buildWorkflow(request);
  const { prompt_id } = await fetchJson<{ prompt_id: string }>(`${baseUrl()}/prompt`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ prompt: workflow, client_id: randomUUID() }),
  });

  const deadline = Date.now() + GENERATE_TIMEOUT_MS;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));
    const history = await fetchJson<ComfyHistory>(`${baseUrl()}/history/${prompt_id}`);
    const entry = history[prompt_id];
    if (!entry) continue;
    const images = Object.values(entry.outputs).flatMap((out) => out.images ?? []);
    return images.map((img) => `/api/comfy/view?${new URLSearchParams({ ...img })}`);
  }
  throw new AppError("ComfyUI took longer than 5 minutes.", 504);
}

/**
 * Fetches one image from ComfyUI so the browser can load it from our origin.
 * @param query - The filename/subfolder/type query string from `generateImages`.
 * @returns Upstream HTTP response stream from ComfyUI.
 */
export async function fetchComfyImage(query: string): Promise<Response> {
  return fetch(`${baseUrl()}/view?${query}`);
}

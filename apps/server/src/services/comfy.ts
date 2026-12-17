import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import type { ComfyGenerateRequest, LoraSpec, ServiceState } from "@morpheflow/spec";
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
import { fillWorkflow, type ComfyWorkflow } from "./comfyWorkflow.ts";
import { getSettings } from "./settingsStore.ts";
import {
  findComfyVenvPython,
  findStabilityMatrixComfy,
  findStabilityMatrixDir,
  getStabilityMatrixStatus,
} from "./stabilityMatrix.ts";

export { fillWorkflow, splitBreakChunks, type ComfyWorkflow } from "./comfyWorkflow.ts";

interface ComfyImageRef {
  filename: string;
  subfolder: string;
  type: string;
}

interface ComfyHistoryEntry {
  outputs: Record<string, { images?: ComfyImageRef[] }>;
  status?: { status_str?: string; messages?: [string, Record<string, unknown>][] };
}

type ComfyHistory = Record<string, ComfyHistoryEntry>;

let launchedAt = 0;

const baseUrl = () => getSettings().comfy.url.replace(/\/$/, "");
const normalizeRel = (p: string): string => p.replaceAll("\\", "/").toLowerCase();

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
 * Works out how to start ComfyUI: Settings launch command, Stability Matrix ComfyUI,
 * configured working folder (portable script, venv, or git main.py), or Desktop exe.
 * @returns The launch plan, or null if no ComfyUI install was found.
 */
export function findComfyLaunch(): LaunchPlan | null {
  const { launchCommand, workingDir, stabilityMatrixEnabled, stabilityMatrixDir } =
    getSettings().comfy;
  if (launchCommand) return { command: launchCommand, cwd: workingDir };
  if (stabilityMatrixEnabled) {
    const smDir = findStabilityMatrixDir(stabilityMatrixDir);
    const smComfy = smDir ? findStabilityMatrixComfy(smDir) : null;
    if (smComfy) return { command: smComfy.launchCommand, cwd: smComfy.workingDir };
  }
  if (workingDir) {
    const script = PORTABLE_LAUNCH_SCRIPTS.find((s) => fs.existsSync(path.join(workingDir, s)));
    if (script) return { command: script, cwd: workingDir };
    if (fs.existsSync(path.join(workingDir, "main.py"))) {
      const venvPy = findComfyVenvPython(workingDir);
      return { command: venvPy ? `"${venvPy}" main.py` : "python main.py", cwd: workingDir };
    }
  }
  const desktop = DESKTOP_EXE_CANDIDATES.find((exe) => fs.existsSync(exe));
  return desktop ? { command: `"${desktop}"`, cwd: path.dirname(desktop) } : null;
}

/**
 * Starts ComfyUI (see `findComfyLaunch`), unless it's already running or starting.
 * @throws AppError when no ComfyUI installation is found.
 */
export async function launchComfy(): Promise<void> {
  if ((await comfyStatus()) !== "down") return;
  const plan = findComfyLaunch();
  if (!plan) {
    throw new AppError(
      "No ComfyUI install found. Install ComfyUI (or enable Stability Matrix in Settings → ComfyUI).",
    );
  }
  launchDetached(plan.command, [], plan.cwd);
  launchedAt = Date.now();
}

function dedupeBySlash(primary: string[], secondary: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const name of [...secondary, ...primary]) {
    const key = normalizeRel(name);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(name);
  }
  return out;
}

/**
 * Installed LoRA filenames from ComfyUI's `LoraLoader` node info, merged with Stability Matrix LoRAs.
 * @returns Deduplicated array of LoRA filenames.
 */
export async function listComfyLoras(): Promise<string[]> {
  const custom = getStabilityMatrixStatus(false).loras.map((l) => l.fileName);
  try {
    const info = await fetchJson<
      Record<string, { input?: { required?: { lora_name?: [unknown[]] } } }>
    >(`${baseUrl()}/object_info/LoraLoader`, {}, HEALTH_CHECK_TIMEOUT_MS);
    const list = info.LoraLoader?.input?.required?.lora_name?.[0];
    const live = Array.isArray(list) ? list.filter((x): x is string => typeof x === "string") : [];
    return dedupeBySlash(custom, live);
  } catch {
    return custom;
  }
}

async function listLiveCheckpoints(): Promise<string[]> {
  try {
    const info = await fetchJson<
      Record<string, { input?: { required?: { ckpt_name?: [unknown[]] } } }>
    >(`${baseUrl()}/object_info/CheckpointLoaderSimple`, {}, HEALTH_CHECK_TIMEOUT_MS);
    const list = info.CheckpointLoaderSimple?.input?.required?.ckpt_name?.[0];
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

async function pickCheckpoint(override?: string): Promise<string> {
  const customCheckpoints = getStabilityMatrixStatus(false).checkpoints.map((c) => c.fileName);
  const chosen = override?.trim() || getSettings().comfy.checkpoint || customCheckpoints[0] || "";
  const live = await listLiveCheckpoints();
  if (chosen) return live.find((item) => normalizeRel(item) === normalizeRel(chosen)) ?? chosen;
  const first = live[0];
  if (!first) throw new AppError("ComfyUI has no checkpoints installed.");
  return first;
}

async function resolveLoraNames(loras: LoraSpec[]): Promise<LoraSpec[]> {
  if (loras.length === 0) return loras;
  const available = await listComfyLoras();
  const byKey = new Map(available.map((name) => [normalizeRel(name), name]));
  return loras.map((l) => ({ ...l, name: byKey.get(normalizeRel(l.name)) ?? l.name }));
}

async function buildWorkflow(request: ComfyGenerateRequest): Promise<ComfyWorkflow> {
  const { workflowTemplate, nodeMap } = getSettings().comfy;
  const template = JSON.parse(fs.readFileSync(fromRoot(workflowTemplate), "utf8")) as ComfyWorkflow;
  return fillWorkflow(template, nodeMap, {
    positive: request.positive,
    negative: request.negative,
    loras: await resolveLoraNames(request.loras),
    seed: Math.floor(Math.random() * 2 ** 32),
    checkpoint: await pickCheckpoint(request.checkpoint),
  });
}

function readComfyHistoryError(entry: ComfyHistoryEntry): string {
  const errMsg = entry.status?.messages?.find(([kind]) => kind === "execution_error")?.[1];
  const node = typeof errMsg?.node_type === "string" ? `${errMsg.node_type}: ` : "";
  const detail =
    typeof errMsg?.exception_message === "string" ? errMsg.exception_message.trim() : "";
  return detail ? `ComfyUI failed (${node}${detail})` : "ComfyUI workflow execution failed.";
}

/**
 * Queues one generation and waits for it to finish.
 * @param request - Positive/negative prompt text, LoRA selections, and checkpoint override.
 * @returns Backend URLs of the generated images.
 * @throws AppError when ComfyUI is down, rejects the prompt, fails execution, or times out.
 */
export async function generateImages(request: ComfyGenerateRequest): Promise<string[]> {
  if ((await comfyStatus()) !== "up") throw new AppError("ComfyUI isn't running.", 503);
  const workflow = await buildWorkflow(request);
  let queued: { prompt_id: string };
  try {
    queued = await fetchJson<{ prompt_id: string }>(`${baseUrl()}/prompt`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prompt: workflow, client_id: randomUUID() }),
    });
  } catch (err) {
    throw new AppError(
      `ComfyUI rejected the workflow: ${err instanceof Error ? err.message : String(err)}`,
      400,
    );
  }

  const deadline = Date.now() + GENERATE_TIMEOUT_MS;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));
    const history = await fetchJson<ComfyHistory>(`${baseUrl()}/history/${queued.prompt_id}`);
    const entry = history[queued.prompt_id];
    if (!entry) continue;
    if (entry.status?.status_str === "error") throw new AppError(readComfyHistoryError(entry), 502);
    const images = Object.values(entry.outputs).flatMap((out) => out.images ?? []);
    if (images.length === 0) throw new AppError("ComfyUI finished without output images.", 502);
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
  try {
    return await fetch(`${baseUrl()}/view?${query}`, { signal: AbortSignal.timeout(15_000) });
  } catch {
    throw new AppError("Couldn't reach ComfyUI to load image.", 502);
  }
}

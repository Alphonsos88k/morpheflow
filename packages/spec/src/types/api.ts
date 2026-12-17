import type { Provider } from "../constants/providers.ts";
import type {
  ClarifyOutput,
  EnhanceOutput,
  PromptAssistOutput,
  SuggestionsOutput,
} from "../schemas/aiOutputs.ts";
import type { UsageEntry } from "./cost.ts";
import type { ActiveModel, ModelRefreshStatus } from "./models.ts";

/** Connection state of one outside service, shown as a status dot. */
export type ServiceState = "up" | "down" | "starting" | "unknown";

/** Response from GET /api/health. */
export interface HealthResponse {
  comfy: ServiceState;
  blender: ServiceState;
  llm: ServiceState;
  /** Blender agent's model; null when no key is set for its provider. */
  llmModel: ActiveModel | null;
  models: ModelRefreshStatus;
}

/** Response from POST /api/llm/test/:provider. */
export interface LlmTestResponse {
  provider: Provider;
  ok: boolean;
  reply?: string;
  error?: string;
}

/** Response from POST /api/workflow/clarify. */
export interface ClarifyResponse {
  data: ClarifyOutput;
  usage: UsageEntry[];
}

/** Response from POST /api/workflow/enhance. */
export interface EnhanceResponse {
  data: EnhanceOutput;
  usage: UsageEntry[];
}

/** Response from POST /api/workflow/plan. */
export interface BuildPlanResponse {
  plan: string;
  usage: UsageEntry;
}

/** Response from POST /api/workflow/suggestions. */
export interface SuggestionsResponse {
  data: SuggestionsOutput;
  usage: UsageEntry[];
}

/** Response from POST /api/workflow/prompt-assist. */
export interface PromptAssistResponse {
  data: PromptAssistOutput;
  usage: UsageEntry[];
}

/** Response from POST /api/comfy/generate. */
export interface ComfyGenerateResponse {
  /** URLs (served by our backend) of the generated images. */
  images: string[];
}

/** Response from GET /api/comfy/loras. */
export interface ComfyLorasResponse {
  loras: string[];
}

/** One tool call the Blender agent made, for the live log. */
export interface AgentStep {
  tool: string;
  summary: string;
}

/** Response from POST /api/blender/run. */
export interface BlenderRunResponse {
  steps: AgentStep[];
  finalText: string;
  usage: UsageEntry;
  /** Path of the .blend backup saved before this run; null if saving failed (e.g. empty scene). */
  blendVersion: string | null;
  /** Viewport preview captured after the run (data URI), or null if unavailable. */
  screenshot: string | null;
}

/** Response from POST /api/blender/undo. */
export interface BlenderUndoResponse {
  restoredVersion: string;
  remainingVersions: string[];
}

/** Response from GET /api/blender/tools. */
export interface BlenderToolsResponse {
  tools: string[];
}

/** Response from POST /api/system/pick-path. */
export interface PickPathResponse {
  /** Chosen path, or null if the user cancelled. */
  path: string | null;
}

/** Error shape every failing API route returns. */
export interface ApiError {
  error: string;
}

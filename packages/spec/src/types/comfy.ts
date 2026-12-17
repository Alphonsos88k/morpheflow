import type { ModelFamily } from "../constants/models.ts";

/** Category of a discovered local model file inside Stability Matrix. */
export type CustomModelKind = "checkpoint" | "diffusion_model" | "lora";

/** One custom or distilled model discovered from a 3rd-party manager such as Stability Matrix. */
export interface CustomModelInfo {
  /** Filename (or subfolder-relative path) passed to ComfyUI's loader. */
  fileName: string;
  /** Absolute path to the model weights on disk. */
  filePath: string;
  /** Human display name from sidecar metadata, or cleaned filename stem. */
  displayName: string;
  /** Version label from sidecar metadata (e.g. "v3.0"), if known. */
  versionName: string | null;
  /** Mapped morpheFlow prompt family ("SDXL", "Pony", "Illustrious", "Flux", "SD3.5"). */
  modelFamily: ModelFamily;
  /** Raw base model string from sidecar metadata (e.g. "Illustrious", "SD 1.5"). */
  baseModelRaw: string | null;
  /** Model category. */
  kind: CustomModelKind;
  /** Civitai model ID from sidecar, if known. */
  civitaiModelId: number | null;
  /** Civitai model-version ID from sidecar, if known. */
  civitaiVersionId: number | null;
  /** SHA256 hash from sidecar, if known. */
  sha256: string | null;
  /** Trained trigger words from sidecar metadata. */
  trainedWords: string[];
  /** Descriptive tags from sidecar metadata. */
  tags: string[];
  /** Plain-text usage notes stripped from model/version HTML descriptions. */
  usageNotes: string | null;
  /** Backend URL serving the local preview thumbnail, or null if none exists. */
  previewUrl: string | null;
}

/** One SFW reference image with generation metadata from Civitai or local sidecars. */
export interface CivitaiSfwExample {
  /** Civitai or local example identifier. */
  id: string;
  /** Validated HTTP(S) image URL for the SFW example. */
  imageUrl: string;
  /** Image width in pixels. */
  width: number;
  /** Image height in pixels. */
  height: number;
  /** Positive generation prompt from image metadata. */
  prompt: string;
  /** Negative generation prompt from image metadata. */
  negativePrompt: string;
  /** Sampler name reported in metadata, or null. */
  sampler: string | null;
  /** Sampling steps count reported in metadata, or null. */
  steps: number | null;
  /** Guidance CFG scale reported in metadata, or null. */
  cfgScale: number | null;
  /** Seed reported in metadata, or null. */
  seed: number | null;
  /** Explicit resolution label (e.g. "832x1216"), or null if unreported. */
  size: string | null;
}

/** Recommended sampler/step/CFG guidance aggregated from examples and sidecar notes. */
export interface RecommendedComfySettings {
  /** Most common sampler across SFW examples. */
  sampler?: string;
  /** Median sampling steps across SFW examples. */
  steps?: number;
  /** Median CFG guidance scale across SFW examples. */
  cfgScale?: number;
  /** Most common explicit resolution across SFW examples. */
  resolution?: string;
  /** Concise trigger word and creator usage tips. */
  tips: string[];
}

/** Response from GET /api/comfy/civitai-assist. */
export interface CivitaiAssistResponse {
  /** Matching custom model metadata, or null if not found. */
  model: CustomModelInfo | null;
  /** Strictly SFW example generations with prompt metadata. */
  examples: CivitaiSfwExample[];
  /** Aggregated sampler/CFG/step guidance and model tips. */
  recommendedSettings: RecommendedComfySettings;
  /** Source used to populate the assist payload. */
  source: "civitai_api" | "local_sidecar" | "none";
}

/** Response from GET /api/comfy/stability-matrix. */
export interface StabilityMatrixStatusResponse {
  /** Whether Stability Matrix 3rd-party integration is enabled in Settings. */
  enabled: boolean;
  /** Resolved Stability Matrix Data directory path, or null. */
  detectedDir: string | null;
  /** Resolved Stability Matrix ComfyUI working directory path, or null. */
  comfyDir: string | null;
  /** Discovered checkpoints and diffusion models. */
  checkpoints: CustomModelInfo[];
  /** Discovered LoRA / LyCORIS models. */
  loras: CustomModelInfo[];
}

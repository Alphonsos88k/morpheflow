import { z } from "zod";
import type {
  CivitaiAssistResponse,
  CivitaiSfwExample,
  CustomModelInfo,
  CustomModelKind,
  RecommendedComfySettings,
} from "@morpheflow/spec";
import { fetchJson } from "../lib/fetchJson.ts";
import {
  extractLocalSfwExamples,
  isSfwCivitaiImage,
  toSfwExample,
  type RawCivitaiImage,
} from "./civitaiFilter.ts";
import { getStabilityMatrixStatus, stripHtmlNotes } from "./stabilityMatrix.ts";

export {
  extractLocalSfwExamples,
  isSfwCivitaiImage,
  type RawCivitaiImage,
} from "./civitaiFilter.ts";

const CivitaiImagesSchema = z
  .object({
    items: z.array(z.record(z.string(), z.unknown())).optional(),
  })
  .passthrough();

const CivitaiVersionHashSchema = z.object({ id: z.unknown().optional() }).passthrough();

const CIVITAI_TIMEOUT_MS = 5000;

const median = (nums: number[]): number | undefined => {
  if (nums.length === 0) return undefined;
  const sorted = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1]! + sorted[mid]!) / 2 : sorted[mid];
};

const mostFrequent = (items: string[]): string | undefined => {
  if (items.length === 0) return undefined;
  const counts = new Map<string, number>();
  for (const item of items) counts.set(item, (counts.get(item) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
};

/**
 * Derives recommended sampler, steps, CFG, resolution, and concise creator tips from SFW examples and sidecar notes.
 * @param model - Discovered custom model metadata, or null.
 * @param examples - Verified SFW reference examples.
 * @returns Recommended ComfyUI settings and usage tips.
 */
export function buildRecommendedSettings(
  model: CustomModelInfo | null,
  examples: CivitaiSfwExample[],
): RecommendedComfySettings {
  const samplers = examples.map((e) => e.sampler).filter((s): s is string => Boolean(s));
  const steps = examples.map((e) => e.steps).filter((n): n is number => n !== null);
  const cfgs = examples.map((e) => e.cfgScale).filter((n): n is number => n !== null);
  const sizes = examples.map((e) => e.size).filter((s): s is string => Boolean(s));

  const tips: string[] = [];
  if (model?.trainedWords.length) tips.push(`Trigger words: ${model.trainedWords.join(", ")}`);
  if (model?.usageNotes) {
    const clean = stripHtmlNotes(model.usageNotes, 900);
    const lines = clean
      .split("\n")
      .map((l) => l.replace(/^[-*•#\s]+/, "").trim())
      .filter((l) => l.length >= 4 && !/^https?:\/\//i.test(l) && !/^[-_=]{3,}$/.test(l))
      .slice(0, 3);
    tips.push(...lines);
  }
  return {
    sampler: mostFrequent(samplers),
    steps: median(steps),
    cfgScale: median(cfgs),
    resolution: mostFrequent(sizes),
    tips,
  };
}

async function resolveVersionId(model: CustomModelInfo): Promise<number | null> {
  if (model.civitaiVersionId && model.civitaiVersionId > 0) return model.civitaiVersionId;
  if (!model.sha256) return null;
  try {
    const raw = await fetchJson<unknown>(
      `https://civitai.com/api/v1/model-versions/by-hash/${encodeURIComponent(model.sha256)}`,
      { headers: { "User-Agent": "morpheflow" } },
      CIVITAI_TIMEOUT_MS,
    );
    const parsed = CivitaiVersionHashSchema.safeParse(raw);
    const id = parsed.success ? parsed.data.id : undefined;
    return typeof id === "number" && Number.isFinite(id) && id > 0 ? id : null;
  } catch {
    return null;
  }
}

async function fetchCivitaiSfwExamples(versionId: number): Promise<CivitaiSfwExample[]> {
  const raw = await fetchJson<unknown>(
    `https://civitai.com/api/v1/images?modelVersionId=${versionId}&nsfw=None&browsingLevel=1&sort=Most+Reactions&limit=20`,
    { headers: { "User-Agent": "morpheflow" } },
    CIVITAI_TIMEOUT_MS,
  );
  const parsed = CivitaiImagesSchema.safeParse(raw);
  if (!parsed.success || !parsed.data.items) return [];
  return parsed.data.items
    .map((item) => item as RawCivitaiImage)
    .filter(isSfwCivitaiImage)
    .slice(0, 8)
    .map(toSfwExample);
}

const normalizeModelKey = (name: string): string => name.trim().replaceAll("\\", "/").toLowerCase();

/**
 * Fetches SFW reference images and generation metadata for a selected Stability Matrix model
 * from Civitai, falling back cleanly to local sidecars when offline or when API returns 0 SFW examples.
 * @param fileName - Model filename from `CustomModelInfo.fileName`.
 * @param kind - Optional model category filter to avoid collisions across subfolders.
 * @returns Model metadata, strictly SFW examples, and recommended sampler/steps/CFG settings.
 */
export async function getCivitaiSfwAssist(
  fileName: string,
  kind?: CustomModelKind,
): Promise<CivitaiAssistResponse> {
  const status = getStabilityMatrixStatus(false);
  const key = normalizeModelKey(fileName);
  const pool =
    kind === "lora"
      ? status.loras
      : kind === "checkpoint" || kind === "diffusion_model"
        ? status.checkpoints.filter((m) => m.kind === kind)
        : [...status.checkpoints, ...status.loras];
  const model = pool.find((m) => normalizeModelKey(m.fileName) === key) ?? null;

  if (!model) {
    return { model: null, examples: [], recommendedSettings: { tips: [] }, source: "none" };
  }
  const versionId = await resolveVersionId(model);
  if (versionId) {
    try {
      const examples = await fetchCivitaiSfwExamples(versionId);
      if (examples.length > 0) {
        return {
          model,
          examples,
          recommendedSettings: buildRecommendedSettings(model, examples),
          source: "civitai_api",
        };
      }
    } catch {
      // Offline or rate-limited: fall back to local sidecars below.
    }
  }
  const localExamples = extractLocalSfwExamples(model.filePath, model.civitaiVersionId);
  const hasSidecarMeta = Boolean(
    localExamples.length > 0 || model.usageNotes || model.trainedWords.length || model.tags.length,
  );
  return {
    model,
    examples: localExamples,
    recommendedSettings: buildRecommendedSettings(model, localExamples),
    source: hasSidecarMeta ? "local_sidecar" : "none",
  };
}

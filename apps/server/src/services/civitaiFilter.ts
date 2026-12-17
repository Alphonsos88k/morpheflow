import fs from "node:fs";
import path from "node:path";
import type { CivitaiSfwExample } from "@morpheflow/spec";
import { loadStabilityManifest, type RawModelSidecar } from "./stabilityMatrix.ts";

/** Raw Civitai image metadata record from the Civitai API or local sidecars. */
export interface RawCivitaiImage {
  id?: unknown;
  url?: unknown;
  nsfw?: unknown;
  nsfwLevel?: unknown;
  width?: unknown;
  height?: unknown;
  meta?: Record<string, unknown> | null;
}

const isHttpUrl = (url: string): boolean => /^https?:\/\//i.test(url.trim());

/**
 * Strictly verifies that a Civitai image entry is SFW (`nsfw` is `false`/`"None"` and
 * `nsfwLevel` is `1` / `"None"` / `"PG"`, requiring prompt metadata and an HTTP(S) image URL).
 * @param image - Raw image record from Civitai API or local sidecar JSON.
 * @returns True only when explicitly SFW across both fields with valid prompt metadata.
 */
export function isSfwCivitaiImage(image: RawCivitaiImage): boolean {
  if (typeof image.url !== "string" || !isHttpUrl(image.url)) return false;
  const prompt = image.meta?.prompt;
  if (typeof prompt !== "string" || !prompt.trim()) return false;
  if (image.nsfw === undefined && image.nsfwLevel === undefined) return false;

  if (image.nsfw !== undefined) {
    if (typeof image.nsfw === "boolean") {
      if (image.nsfw) return false;
    } else if (typeof image.nsfw === "string") {
      if (image.nsfw.trim().toLowerCase() !== "none") return false;
    } else {
      return false;
    }
  }

  if (image.nsfwLevel !== undefined) {
    if (typeof image.nsfwLevel === "number") {
      if (image.nsfwLevel !== 1) return false;
    } else if (typeof image.nsfwLevel === "string") {
      const lvl = image.nsfwLevel.trim().toLowerCase();
      if (lvl !== "none" && lvl !== "pg" && lvl !== "1") return false;
    } else {
      return false;
    }
  }
  return true;
}

const strMeta = (meta: Record<string, unknown>, ...keys: string[]): string | null => {
  for (const key of keys) {
    const val = meta[key];
    if (typeof val === "string" && val.trim()) return val.trim();
  }
  return null;
};

const numMeta = (meta: Record<string, unknown>, ...keys: string[]): number | null => {
  for (const key of keys) {
    const val = meta[key];
    if (typeof val === "number" && Number.isFinite(val)) return val;
    if (typeof val === "string" && val.trim() && Number.isFinite(Number(val))) return Number(val);
  }
  return null;
};

/** Maps a verified SFW Civitai image record into a `CivitaiSfwExample`. */
export function toSfwExample(image: RawCivitaiImage, index: number): CivitaiSfwExample {
  const meta = image.meta ?? {};
  const hasWidth = typeof image.width === "number" && image.width > 0;
  const hasHeight = typeof image.height === "number" && image.height > 0;
  const width = hasWidth ? (image.width as number) : 1024;
  const height = hasHeight ? (image.height as number) : 1024;
  return {
    id: String(image.id ?? `local-${index}`),
    imageUrl: String(image.url).trim(),
    width,
    height,
    prompt: strMeta(meta, "prompt") ?? "",
    negativePrompt: strMeta(meta, "negativePrompt", "Negative prompt") ?? "",
    sampler: strMeta(meta, "sampler", "Sampler"),
    steps: numMeta(meta, "steps", "Steps"),
    cfgScale: numMeta(meta, "cfgScale", "CFG scale"),
    seed: numMeta(meta, "seed", "Seed"),
    size: strMeta(meta, "Size") ?? (hasWidth && hasHeight ? `${width}x${height}` : null),
  };
}

function collectSidecarImages(
  modelPath: string,
  preferredVersionId?: number | null,
): RawCivitaiImage[] {
  const folder = path.dirname(modelPath);
  const fileName = path.basename(modelPath);
  const stem = path.basename(modelPath, path.extname(modelPath));
  const found: RawCivitaiImage[] = [];

  for (const ext of loadStabilityManifest().sidecarExtensions) {
    const file = [path.join(folder, `${stem}${ext}`), path.join(folder, `${fileName}${ext}`)].find(
      (p) => fs.existsSync(p),
    );
    if (!file) continue;
    try {
      const data = JSON.parse(fs.readFileSync(file, "utf8")) as RawModelSidecar;
      const versionMatch = preferredVersionId
        ? data.modelVersions?.find((v) => v.id === preferredVersionId)?.images
        : undefined;
      for (const batch of [
        data.images,
        data.Images,
        versionMatch,
        data.modelVersions?.[0]?.images,
      ]) {
        if (Array.isArray(batch)) found.push(...(batch as RawCivitaiImage[]));
      }
    } catch {
      // Ignore malformed sidecars.
    }
  }
  return found;
}

/**
 * Extracts local SFW reference examples stored in sidecars (`.cm-info.json`, `.civitai.info`, `.json`).
 * @param modelPath - Absolute path to the model weights file.
 * @param preferredVersionId - Optional Civitai version ID to match inside multi-version `.json` sidecars.
 * @returns Up to 8 verified SFW reference examples with prompt metadata.
 */
export function extractLocalSfwExamples(
  modelPath: string,
  preferredVersionId?: number | null,
): CivitaiSfwExample[] {
  const seen = new Set<string>();
  return collectSidecarImages(modelPath, preferredVersionId)
    .filter(isSfwCivitaiImage)
    .filter((img) => {
      const key = String(img.url).trim();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, 8)
    .map(toSfwExample);
}

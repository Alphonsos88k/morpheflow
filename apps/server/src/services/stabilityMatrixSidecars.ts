import fs from "node:fs";
import path from "node:path";
import type { CustomModelInfo, CustomModelKind, ModelFamily } from "@morpheflow/spec";
import type { StabilityMatrixManifest } from "./stabilityMatrixDiscovery.ts";

/** Merged raw metadata parsed from `.cm-info.json`, `.civitai.info`, or `.json` sidecars. */
export interface RawModelSidecar {
  ModelId?: unknown;
  modelId?: unknown;
  id?: unknown;
  ModelName?: unknown;
  name?: unknown;
  ModelDescription?: unknown;
  description?: unknown;
  Tags?: unknown;
  tags?: unknown;
  VersionId?: unknown;
  VersionName?: unknown;
  VersionDescription?: unknown;
  BaseModel?: unknown;
  baseModel?: unknown;
  Hashes?: { SHA256?: unknown };
  TrainedWords?: unknown;
  trainedWords?: unknown;
  model?: { name?: unknown; description?: unknown; tags?: unknown };
  files?: { hashes?: { SHA256?: unknown } }[];
  images?: unknown[];
  Images?: unknown[];
  modelVersions?: {
    id?: unknown;
    name?: unknown;
    baseModel?: unknown;
    description?: unknown;
    trainedWords?: unknown;
    files?: { hashes?: { SHA256?: unknown } }[];
    images?: unknown[];
  }[];
}

const isFile = (p: string): boolean => {
  try {
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
};

const strArr = (val: unknown): string[] | null =>
  Array.isArray(val) && val.length > 0 && val.every((x) => typeof x === "string") ? val : null;

const numOrNull = (val: unknown): number | null =>
  typeof val === "number" && Number.isFinite(val) ? val : null;

const strOrNull = (val: unknown): string | null =>
  typeof val === "string" && val.trim() ? val.trim() : null;

/**
 * Maps a raw Civitai / Stability Matrix base-model string to a morpheFlow `ModelFamily`.
 * @param raw - Base model string such as `"Illustrious"`, `"Pony"`, `"Flux.1 D"`, or `"SD 3.5"`.
 * @returns Mapped `ModelFamily`.
 */
export function mapBaseModelToFamily(raw: string | null | undefined): ModelFamily {
  const text = (raw ?? "").toLowerCase();
  if (text.includes("illustrious") || text.includes("noob")) return "Illustrious";
  if (text.includes("pony")) return "Pony";
  if (text.includes("flux")) return "Flux";
  if (text.includes("3.5") || /\bsd\s?3\b/.test(text)) return "SD3.5";
  return "SDXL";
}

/**
 * Strips HTML markup from Civitai descriptions into compact plain text.
 * @param html - Raw HTML description string from sidecar metadata.
 * @param maxLength - Maximum plain-text length before truncating with an ellipsis.
 * @returns Cleaned plain-text usage notes.
 */
export function stripHtmlNotes(html: string, maxLength = 480): string {
  const plain = html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|h\d|tr)\s*>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&(apos|#0*39|#x0*27);/gi, "'")
    .replace(/&amp;/g, "&")
    .replace(/[ \t]+/g, " ")
    .replace(/[ \t]*\n[ \t]*/g, "\n")
    .replace(/\n{2,}/g, "\n")
    .trim();
  return plain.length > maxLength ? `${plain.slice(0, maxLength - 1).trim()}…` : plain;
}

/** Reads and merges `.json`, `.civitai.info`, and `.cm-info.json` sidecars cleanly. */
export function readModelSidecars(
  folder: string,
  stem: string,
  fileName: string,
  exts: string[],
): RawModelSidecar {
  const merged: RawModelSidecar = {};
  for (const ext of [...exts].reverse()) {
    const hit = [path.join(folder, `${stem}${ext}`), path.join(folder, `${fileName}${ext}`)].find(
      (p) => isFile(p),
    );
    if (!hit) continue;
    try {
      const parsed: unknown = JSON.parse(fs.readFileSync(hit, "utf8"));
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) continue;
      for (const [key, val] of Object.entries(parsed)) {
        if (Array.isArray(val) && val.length === 0) continue;
        (merged as Record<string, unknown>)[key] = val;
      }
    } catch {
      // Ignore malformed sidecar JSON.
    }
  }
  return merged;
}

/**
 * Finds a matching preview image file next to a model stem.
 * @param folder - Directory containing the model file.
 * @param stem - Model filename without its extension.
 * @param previewExts - Ordered preview extensions from the manifest.
 * @returns Path to the first existing preview image file, or null if none exists.
 */
export function findModelPreviewFile(
  folder: string,
  stem: string,
  previewExts: string[],
): string | null {
  for (const ext of previewExts) {
    const candidate = path.join(folder, `${stem}${ext}`);
    if (isFile(candidate)) return candidate;
  }
  return null;
}

/** Builds one `CustomModelInfo` entry from a model file path and its merged sidecar JSON. */
export function toCustomModelInfo(
  baseDir: string,
  fullPath: string,
  ext: string,
  kind: CustomModelKind,
  manifest: StabilityMatrixManifest,
): CustomModelInfo {
  const folder = path.dirname(fullPath);
  const fileName = path.basename(fullPath);
  const stem = fileName.slice(0, -ext.length);
  const relFile = path.relative(baseDir, fullPath).replaceAll("\\", "/");
  const meta = readModelSidecars(folder, stem, fileName, manifest.sidecarExtensions);
  const firstVer = meta.modelVersions?.[0];
  const baseModelRaw =
    strOrNull(meta.BaseModel) ?? strOrNull(meta.baseModel) ?? strOrNull(firstVer?.baseModel);
  const rawDesc =
    strOrNull(meta.VersionDescription) ??
    strOrNull(meta.ModelDescription) ??
    strOrNull(firstVer?.description) ??
    strOrNull(meta.model?.description) ??
    strOrNull(meta.description);
  const preview = findModelPreviewFile(folder, stem, manifest.previewExtensions);
  return {
    fileName: relFile,
    filePath: fullPath,
    displayName:
      strOrNull(meta.ModelName) ??
      strOrNull(meta.model?.name) ??
      strOrNull(meta.name) ??
      stem.replace(/[_-]+/g, " "),
    versionName: strOrNull(meta.VersionName) ?? strOrNull(firstVer?.name),
    modelFamily: mapBaseModelToFamily(baseModelRaw),
    baseModelRaw,
    kind,
    civitaiModelId: numOrNull(meta.ModelId) ?? numOrNull(meta.modelId) ?? numOrNull(meta.id),
    civitaiVersionId:
      numOrNull(meta.VersionId) ??
      numOrNull(firstVer?.id) ??
      (meta.modelId !== undefined ? numOrNull(meta.id) : null),
    sha256:
      strOrNull(meta.Hashes?.SHA256) ??
      strOrNull(meta.files?.[0]?.hashes?.SHA256) ??
      strOrNull(firstVer?.files?.[0]?.hashes?.SHA256),
    trainedWords:
      strArr(meta.TrainedWords) ??
      strArr(meta.trainedWords) ??
      strArr(firstVer?.trainedWords) ??
      [],
    tags: strArr(meta.Tags) ?? strArr(meta.tags) ?? strArr(meta.model?.tags) ?? [],
    usageNotes: rawDesc ? stripHtmlNotes(rawDesc) : null,
    previewUrl: preview
      ? `/api/comfy/models/preview?kind=${encodeURIComponent(kind)}&file=${encodeURIComponent(relFile)}`
      : null,
  };
}

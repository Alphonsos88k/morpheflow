import fs from "node:fs";
import path from "node:path";
import type {
  CustomModelInfo,
  CustomModelKind,
  StabilityMatrixStatusResponse,
} from "@morpheflow/spec";
import { log } from "../lib/logger.ts";
import { getSettings, updateSettings } from "./settingsStore.ts";
import {
  findStabilityMatrixComfy,
  findStabilityMatrixDir,
  loadStabilityManifest,
  toRelativeSubdir,
  type StabilityMatrixManifest,
} from "./stabilityMatrixDiscovery.ts";
import { findModelPreviewFile, toCustomModelInfo } from "./stabilityMatrixSidecars.ts";

export {
  findComfyVenvPython,
  findStabilityMatrixComfy,
  findStabilityMatrixDir,
  loadStabilityManifest,
  resolveStabilityDataDir,
  type StabilityMatrixManifest,
} from "./stabilityMatrixDiscovery.ts";
export {
  findModelPreviewFile,
  mapBaseModelToFamily,
  readModelSidecars,
  stripHtmlNotes,
  type RawModelSidecar,
} from "./stabilityMatrixSidecars.ts";

const isDir = (p: string): boolean => {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
};

const isFile = (p: string): boolean => {
  try {
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
};

/** Walks `baseDir` recursively to collect model files while guarding against symlink cycles or unreadable subfolders. */
function scanModelFolder(
  baseDir: string,
  kind: CustomModelKind,
  manifest: StabilityMatrixManifest,
): CustomModelInfo[] {
  if (!isDir(baseDir)) return [];
  const results: CustomModelInfo[] = [];
  const seenDirs = new Set<string>();

  const walk = (current: string) => {
    let realCurrent: string;
    try {
      realCurrent = fs.realpathSync(current);
    } catch {
      return;
    }
    if (seenDirs.has(realCurrent)) return;
    seenDirs.add(realCurrent);

    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const fullPath = path.join(current, entry.name);
      if (isDir(fullPath)) {
        walk(fullPath);
        continue;
      }
      const ext = path.extname(entry.name).toLowerCase();
      if (manifest.modelExtensions.includes(ext) && isFile(fullPath)) {
        results.push(toCustomModelInfo(baseDir, fullPath, ext, kind, manifest));
      }
    }
  };
  walk(baseDir);
  return results;
}

/**
 * Scans Stability Matrix `Data/Models` directories for checkpoints, diffusion models, and LoRAs.
 * @param dataDir - Resolved Stability Matrix `Data` folder path.
 * @returns Discovered checkpoints and LoRAs sorted alphabetically by display name.
 */
export function scanStabilityMatrixModels(dataDir: string): {
  checkpoints: CustomModelInfo[];
  loras: CustomModelInfo[];
} {
  const manifest = loadStabilityManifest();
  const byName = (a: CustomModelInfo, b: CustomModelInfo) =>
    a.displayName.localeCompare(b.displayName);
  const checkpoints = [
    ...scanModelFolder(
      path.join(
        dataDir,
        toRelativeSubdir(manifest.modelSubdirs.checkpoints[0] ?? "Models/StableDiffusion"),
      ),
      "checkpoint",
      manifest,
    ),
    ...manifest.modelSubdirs.checkpoints
      .slice(1)
      .flatMap((sub) =>
        scanModelFolder(path.join(dataDir, toRelativeSubdir(sub)), "diffusion_model", manifest),
      ),
  ].sort(byName);
  const loras = manifest.modelSubdirs.loras
    .flatMap((sub) => scanModelFolder(path.join(dataDir, toRelativeSubdir(sub)), "lora", manifest))
    .sort(byName);
  return { checkpoints, loras };
}

const isContained = (parent: string, child: string): boolean => {
  const norm = (p: string) => (process.platform === "win32" ? p.toLowerCase() : p);
  return norm(child).startsWith(`${norm(parent)}${path.sep}`);
};

/**
 * Safely resolves the local preview image path for a Stability Matrix model, verifying confinement and realpaths.
 * @param kind - Model category (`checkpoint`, `diffusion_model`, or `lora`).
 * @param fileName - Relative model filename inside its Stability Matrix folder.
 * @returns Absolute path to the preview image, or null if disabled, invalid, escaped, or missing.
 */
export function resolvePreviewFilePath(kind: CustomModelKind, fileName: string): string | null {
  const settings = getSettings();
  if (!settings.comfy.stabilityMatrixEnabled) return null;
  if (
    !fileName ||
    fileName.includes("\0") ||
    path.isAbsolute(fileName) ||
    /[\\/]\.?$/.test(fileName)
  ) {
    return null;
  }
  const dataDir = findStabilityMatrixDir(settings.comfy.stabilityMatrixDir);
  if (!dataDir) return null;
  const manifest = loadStabilityManifest();
  const subdirs =
    kind === "lora"
      ? manifest.modelSubdirs.loras
      : kind === "diffusion_model"
        ? manifest.modelSubdirs.checkpoints.slice(1)
        : manifest.modelSubdirs.checkpoints.slice(0, 1);

  for (const sub of subdirs) {
    const baseDir = path.resolve(dataDir, toRelativeSubdir(sub));
    const modelPath = path.resolve(baseDir, fileName);
    if (!isContained(baseDir, modelPath) || !isFile(modelPath)) continue;
    const found = findModelPreviewFile(
      path.dirname(modelPath),
      path.basename(modelPath, path.extname(modelPath)),
      manifest.previewExtensions,
    );
    if (!found) continue;
    try {
      const realBase = fs.realpathSync(baseDir);
      const realFound = fs.realpathSync(found);
      if (isContained(realBase, realFound) && isFile(realFound)) return realFound;
    } catch {
      continue;
    }
  }
  return null;
}

/**
 * Returns Stability Matrix detection status and custom models; when `syncSettings` is true and
 * Stability Matrix is enabled, persists newly discovered paths when unset.
 * @param syncSettings - Whether to persist newly discovered paths into Settings.
 * @returns Current Stability Matrix status and scanned model catalog.
 */
export function getStabilityMatrixStatus(syncSettings = false): StabilityMatrixStatusResponse {
  const settings = getSettings();
  if (!settings.comfy.stabilityMatrixEnabled) {
    return { enabled: false, detectedDir: null, comfyDir: null, checkpoints: [], loras: [] };
  }
  const dataDir = findStabilityMatrixDir(settings.comfy.stabilityMatrixDir);
  if (!dataDir) {
    return { enabled: true, detectedDir: null, comfyDir: null, checkpoints: [], loras: [] };
  }
  const comfy = findStabilityMatrixComfy(dataDir);
  if (syncSettings) {
    const patch: Partial<typeof settings.comfy> = {};
    if (!settings.comfy.stabilityMatrixDir) patch.stabilityMatrixDir = dataDir;
    if (comfy && !settings.comfy.workingDir) patch.workingDir = comfy.workingDir;
    if (Object.keys(patch).length > 0) {
      updateSettings({ comfy: patch });
      log.info(`Stability Matrix: detected Data at ${dataDir}`);
    }
  }
  const { checkpoints, loras } = scanStabilityMatrixModels(dataDir);
  return {
    enabled: true,
    detectedDir: dataDir,
    comfyDir: comfy?.workingDir ?? null,
    checkpoints,
    loras,
  };
}

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { z } from "zod";
import { fromRoot } from "../lib/paths.ts";

const ManifestSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  defaultDirNames: z.array(z.string().min(1)).min(1),
  comfyPackageSubdir: z.string().min(1),
  modelSubdirs: z.object({
    checkpoints: z.array(z.string().min(1)).min(1),
    loras: z.array(z.string().min(1)).min(1),
  }),
  modelExtensions: z.array(z.string().min(1)).min(1),
  sidecarExtensions: z.array(z.string().min(1)).min(1),
  previewExtensions: z.array(z.string().min(1)).min(1),
});

/** Shape of `3rdparty/stability_matrix/manifest.json`. */
export type StabilityMatrixManifest = z.infer<typeof ManifestSchema>;

const DEFAULT_MANIFEST: StabilityMatrixManifest = {
  id: "stability_matrix",
  name: "Stability Matrix",
  defaultDirNames: ["AI/StabilityMatrix", "StabilityMatrix"],
  comfyPackageSubdir: "Data/Packages/ComfyUI",
  modelSubdirs: {
    checkpoints: ["Data/Models/StableDiffusion", "Data/Models/DiffusionModels"],
    loras: ["Data/Models/Lora", "Data/Models/LyCORIS"],
  },
  modelExtensions: [".safetensors", ".ckpt", ".gguf"],
  sidecarExtensions: [".cm-info.json", ".civitai.info", ".json"],
  previewExtensions: [
    ".preview.jpeg",
    ".preview.png",
    ".preview.webp",
    ".jpeg",
    ".jpg",
    ".png",
    ".webp",
    ".thumb.jpg",
  ],
};

const MANIFEST_PATH = fromRoot("3rdparty/stability_matrix/manifest.json");

/** Strips optional `Data/` prefix from manifest subdirectories. */
export const toRelativeSubdir = (dataRelative: string): string =>
  dataRelative.replace(/^Data[\\/]/i, "");

const isDir = (target: string): boolean => {
  try {
    return fs.statSync(target).isDirectory();
  } catch {
    return false;
  }
};

/**
 * Loads the 3rdparty Stability Matrix adapter manifest with schema validation and safe defaults.
 * @returns Validated Stability Matrix manifest configuration.
 */
export function loadStabilityManifest(): StabilityMatrixManifest {
  try {
    if (!fs.existsSync(MANIFEST_PATH)) return DEFAULT_MANIFEST;
    const raw = JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf8")) as unknown;
    return ManifestSchema.parse(raw);
  } catch {
    return DEFAULT_MANIFEST;
  }
}

/**
 * Resolves a Stability Matrix root or Data folder into its Data directory.
 * @param candidate - Candidate root directory or Data directory path.
 * @returns Resolved `Data` folder path, or null when not a valid Stability Matrix directory.
 */
export function resolveStabilityDataDir(candidate: string): string | null {
  const trimmed = candidate.trim();
  if (!trimmed || !isDir(trimmed)) return null;
  const nested = path.join(trimmed, "Data");
  if (isDir(path.join(nested, "Models")) || isDir(path.join(nested, "Packages"))) return nested;
  if (isDir(path.join(trimmed, "Models")) || isDir(path.join(trimmed, "Packages"))) return trimmed;
  return null;
}

/** Returns Stability Matrix's AppData/XDG config directory for logs and global.json. */
function stabilityAppDataDir(): string | null {
  if (process.platform === "win32")
    return process.env.APPDATA ? path.join(process.env.APPDATA, "StabilityMatrix") : null;
  if (process.platform === "darwin")
    return path.join(os.homedir(), "Library", "Application Support", "StabilityMatrix");
  return path.join(
    process.env.XDG_DATA_HOME || path.join(os.homedir(), ".local", "share"),
    "StabilityMatrix",
  );
}

/** Reads `global.json` in Stability Matrix config dir for configured library locations. */
function findDataDirFromConfig(appDir: string): string | null {
  const file = path.join(appDir, "global.json");
  if (!fs.existsSync(file)) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, unknown>;
    for (const key of [
      "DataDirectory",
      "InstallLocation",
      "LibraryPath",
      "DefaultInstallLocation",
    ]) {
      const val = parsed[key];
      const hit = typeof val === "string" ? resolveStabilityDataDir(val) : null;
      if (hit) return hit;
    }
  } catch {
    // Ignore malformed global.json.
  }
  return null;
}

/** Reads recent Stability Matrix logs (`Logs/app*.log` and root `app*.log`) for Data paths. */
function findDataDirFromLogs(): string | null {
  const appDir = stabilityAppDataDir();
  if (!appDir || !isDir(appDir)) return null;
  const fromCfg = findDataDirFromConfig(appDir);
  if (fromCfg) return fromCfg;

  const logFiles = [
    path.join(appDir, "Logs", "app.log"),
    path.join(appDir, "app.log"),
    path.join(appDir, "app.0.log"),
    path.join(appDir, "app.1.log"),
  ];
  for (const file of logFiles) {
    if (!fs.existsSync(file)) continue;
    try {
      const text = fs.readFileSync(file, "utf8").slice(-200_000);
      for (const m of text.matchAll(
        /([A-Za-z]:[\\/][^"|<>?\r\n;:=]*?[\\/]StabilityMatrix[\\/]Data)/gi,
      )) {
        const resolved = resolveStabilityDataDir(m[1] ?? "");
        if (resolved) return resolved;
      }
    } catch {
      // Ignore unreadable logs.
    }
  }
  return null;
}

/**
 * Finds the Stability Matrix `Data` folder from settings, config/logs, or mounted PC/SSD drives.
 * @param configuredDir - Optional configured root or Data folder path.
 * @returns Resolved `Data` folder path, or null if not found.
 */
export function findStabilityMatrixDir(configuredDir?: string): string | null {
  const explicit = configuredDir?.trim() ?? "";
  if (explicit) return resolveStabilityDataDir(explicit);

  const fromLog = findDataDirFromLogs();
  if (fromLog) return fromLog;

  const manifest = loadStabilityManifest();
  const candidates: string[] = [];
  const appDir = stabilityAppDataDir();
  if (appDir) candidates.push(appDir);
  if (process.platform === "win32") {
    for (let code = 67; code <= 90; code++) {
      const drive = `${String.fromCharCode(code)}:\\`;
      if (!fs.existsSync(drive)) continue;
      for (const sub of manifest.defaultDirNames) candidates.push(path.join(drive, sub));
    }
  } else {
    for (const sub of manifest.defaultDirNames) candidates.push(path.join(os.homedir(), sub));
  }
  for (const dir of candidates) {
    const resolved = resolveStabilityDataDir(dir);
    if (resolved) return resolved;
  }
  return null;
}

/**
 * Finds an embedded Python virtual-environment executable inside a ComfyUI working folder.
 * @param comfyDir - ComfyUI working directory containing `main.py`.
 * @returns Absolute path to `python` inside `venv`/`.venv`, or null if absent.
 */
export function findComfyVenvPython(comfyDir: string): string | null {
  const rel =
    process.platform === "win32" ? path.join("Scripts", "python.exe") : path.join("bin", "python");
  for (const envDir of ["venv", ".venv"]) {
    const exe = path.join(comfyDir, envDir, rel);
    if (fs.existsSync(exe)) return exe;
  }
  return null;
}

/**
 * Locates ComfyUI inside a Stability Matrix `Data` directory and returns its launch plan.
 * @param dataDir - Resolved Stability Matrix `Data` path.
 * @returns Working directory and Python venv launch command, or null if ComfyUI is not installed.
 */
export function findStabilityMatrixComfy(
  dataDir: string,
): { workingDir: string; launchCommand: string } | null {
  const manifest = loadStabilityManifest();
  const comfyDir = path.join(dataDir, toRelativeSubdir(manifest.comfyPackageSubdir));
  if (!fs.existsSync(path.join(comfyDir, "main.py"))) return null;
  const venvPy = findComfyVenvPython(comfyDir);
  return {
    workingDir: comfyDir,
    launchCommand: venvPy ? `"${venvPy}" main.py` : "python main.py",
  };
}

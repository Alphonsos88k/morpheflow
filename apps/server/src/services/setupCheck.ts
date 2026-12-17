import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import type { SetupStatus } from "@morpheflow/spec";
import { PORTABLE_LAUNCH_SCRIPTS } from "../constants/comfy.ts";
import {
  BLENDER_EXE_CANDIDATES,
  BLENDER_PARENT_DIRS,
  BLENDER_VERSION_TIMEOUT_MS,
  COMFY_FOLDER_CANDIDATES,
  DOWNLOAD_URLS,
  MIN_BLENDER_VERSION,
} from "../constants/setup.ts";
import { log } from "../lib/logger.ts";
import { findComfyLaunch } from "./comfy.ts";
import { getSettings, updateSettings } from "./settingsStore.ts";
import { compareVersions, latestVersions, withLatest, type FoundStatus } from "./setupVersions.ts";
import { getStabilityMatrixStatus } from "./stabilityMatrix.ts";

export { compareVersions, isUpdateCheckDue, withLatest } from "./setupVersions.ts";

const run = promisify(execFile);

/**
 * Blender version from an install path like ".../Blender 4.2/blender.exe".
 * @param exe - Blender executable path.
 * @returns Version string such as `"4.2"`, or null when unknown.
 */
export function versionFromPath(exe: string): string | null {
  const folder = exe.replace(/[\\/][^\\/]*$/, "");
  return folder.match(/Blender[ -]?(\d+\.\d+)/i)?.[1] ?? null;
}

const versionCache = new Map<string, string | null>();

async function blenderVersion(exe: string): Promise<string | null> {
  const fromName = versionFromPath(exe);
  if (fromName) return fromName;
  if (versionCache.has(exe)) return versionCache.get(exe) ?? null;
  let version: string | null = null;
  try {
    const { stdout } = await run(exe, ["--version"], {
      timeout: BLENDER_VERSION_TIMEOUT_MS,
      windowsHide: true,
    });
    version = stdout.match(/Blender (\d+\.\d+)/)?.[1] ?? null;
  } catch (err) {
    log.warn(`Couldn't read Blender version from ${exe}`, err instanceof Error ? err.message : err);
  }
  versionCache.set(exe, version);
  return version;
}

function findBlenderInstalls(): string[] {
  const found = BLENDER_EXE_CANDIDATES.filter((exe) => fs.existsSync(exe));
  for (const parent of BLENDER_PARENT_DIRS) {
    if (!fs.existsSync(parent)) continue;
    for (const dir of fs.readdirSync(parent)) {
      const exe = path.join(parent, dir, "blender.exe");
      if (fs.existsSync(exe)) found.push(exe);
    }
  }
  return found;
}

const tooOld = (v: string | null) => v !== null && compareVersions(v, MIN_BLENDER_VERSION) < 0;

function blenderStatusFrom(exe: string, version: string | null, autoFilled: boolean): FoundStatus {
  const base = { downloadUrl: DOWNLOAD_URLS.blender, path: exe, version };
  if (tooOld(version)) {
    return {
      ...base,
      state: "too-old",
      message: autoFilled
        ? `Only Blender ${version} found; ${MIN_BLENDER_VERSION} or newer is needed.`
        : `Blender ${version} found, but ${MIN_BLENDER_VERSION} or newer is needed.`,
    };
  }
  return {
    ...base,
    state: "ok",
    message: autoFilled
      ? `Found Blender ${version ?? ""} automatically.`
      : `Blender ${version ?? ""} ready.`.replace("  ", " "),
  };
}

async function checkBlender(): Promise<FoundStatus> {
  const base = { downloadUrl: DOWNLOAD_URLS.blender };
  const configured = getSettings().blender.exePath;
  if (configured) {
    if (!fs.existsSync(configured)) {
      return {
        ...base,
        state: "moved",
        path: configured,
        version: null,
        message: `Blender was at ${configured} but isn't there anymore.`,
      };
    }
    return blenderStatusFrom(configured, await blenderVersion(configured), false);
  }

  const installs = await Promise.all(
    findBlenderInstalls().map(async (exe) => ({ exe, version: await blenderVersion(exe) })),
  );
  installs.sort((a, b) => compareVersions(b.version ?? "0", a.version ?? "0"));
  const best = installs[0];
  if (!best) {
    return {
      ...base,
      state: "missing",
      path: null,
      version: null,
      message: "Blender isn't installed (or isn't in a usual place). It's needed to build scenes.",
    };
  }
  updateSettings({ blender: { exePath: best.exe } });
  log.info(`Setup check: filled in Blender found at ${best.exe}`);
  return blenderStatusFrom(best.exe, best.version, true);
}

const isComfyFolder = (dir: string) =>
  [...PORTABLE_LAUNCH_SCRIPTS, "main.py"].some((f) => fs.existsSync(path.join(dir, f)));

const commandPath = (command: string) => {
  const first = command.match(/^"([^"]+)"|^(\S+)/);
  const p = first?.[1] ?? first?.[2] ?? "";
  return /[\\/]/.test(p) ? p : null;
};

function checkStabilityMatrixComfy(): FoundStatus | null {
  const { stabilityMatrixDir, stabilityMatrixEnabled } = getSettings().comfy;
  if (!stabilityMatrixEnabled) return null;
  const sm = getStabilityMatrixStatus(!stabilityMatrixDir);
  if (sm.comfyDir) {
    return {
      downloadUrl: DOWNLOAD_URLS.comfy,
      state: "ok",
      path: sm.comfyDir,
      version: comfyVersion(sm.comfyDir),
      message: `ComfyUI via Stability Matrix (${sm.checkpoints.length} models).`,
    };
  }
  if (stabilityMatrixDir && !sm.detectedDir) {
    return {
      downloadUrl: DOWNLOAD_URLS.comfy,
      state: "moved",
      path: stabilityMatrixDir,
      version: null,
      message: `Stability Matrix was at ${stabilityMatrixDir} but isn't there anymore.`,
    };
  }
  return null;
}

function checkComfy(): FoundStatus {
  const base = { downloadUrl: DOWNLOAD_URLS.comfy, version: null };
  const { workingDir, launchCommand } = getSettings().comfy;
  const cmdTarget = commandPath(launchCommand);
  if (cmdTarget && !fs.existsSync(cmdTarget)) {
    return {
      ...base,
      state: "moved",
      path: cmdTarget,
      message: `ComfyUI launcher was at ${cmdTarget} but isn't there anymore.`,
    };
  }

  const smStatus = checkStabilityMatrixComfy();
  if (smStatus) return smStatus;

  if (workingDir && !fs.existsSync(workingDir)) {
    return {
      ...base,
      state: "moved",
      path: workingDir,
      message: `ComfyUI was at ${workingDir} but isn't there anymore.`,
    };
  }

  const plan = findComfyLaunch();
  if (plan) {
    return {
      ...base,
      state: "ok",
      path: plan.cwd || plan.command,
      version: comfyVersion(plan.cwd),
      message: "ComfyUI ready.",
    };
  }

  const found = COMFY_FOLDER_CANDIDATES.find((dir) => fs.existsSync(dir) && isComfyFolder(dir));
  if (found) {
    updateSettings({ comfy: { workingDir: found } });
    log.info(`Setup check: using ComfyUI found at ${found}`);
    return {
      ...base,
      state: "ok",
      path: found,
      version: comfyVersion(found),
      message: "Found ComfyUI automatically.",
    };
  }
  return {
    ...base,
    state: "missing",
    path: null,
    message:
      "ComfyUI isn't installed (or isn't in a usual place). It's optional: it makes concept images.",
  };
}

/**
 * ComfyUI's own version number, read from `comfyui_version.py` in a git install or portable subfolder.
 * @param dir - ComfyUI folder (may be empty).
 * @returns ComfyUI version string, or null when unknown.
 */
export function comfyVersion(dir: string): string | null {
  if (!dir) return null;
  for (const file of [
    path.join(dir, "comfyui_version.py"),
    path.join(dir, "ComfyUI", "comfyui_version.py"),
  ]) {
    if (!fs.existsSync(file)) continue;
    return fs.readFileSync(file, "utf8").match(/__version__\s*=\s*["']([\d.]+)["']/)?.[1] ?? null;
  }
  return null;
}

function rememberVersions(blender: FoundStatus, comfy: FoundStatus): void {
  const saved = getSettings();
  const blenderVer =
    blender.state === "moved" || blender.state === "missing" ? "" : (blender.version ?? "");
  const comfyVer = comfy.state === "ok" ? (comfy.version ?? "") : "";
  if (saved.blender.detectedVersion !== blenderVer || saved.comfy.detectedVersion !== comfyVer) {
    updateSettings({
      blender: { detectedVersion: blenderVer },
      comfy: { detectedVersion: comfyVer },
    });
  }
}

/**
 * Looks for Blender and ComfyUI, auto-detects installs, flags outdated Blender installs, and
 * merges the latest official version metadata.
 * @param options - Pass `{ forceUpdateCheck: true }` to ignore the update schedule.
 * @returns Combined setup status for Blender and ComfyUI.
 */
export async function checkSetup(
  options: { forceUpdateCheck?: boolean } = {},
): Promise<SetupStatus> {
  const [blender, latest] = await Promise.all([
    checkBlender(),
    latestVersions(options.forceUpdateCheck ?? false),
  ]);
  const comfy = checkComfy();
  rememberVersions(blender, comfy);
  return {
    blender: withLatest(blender, latest.blender.latest, "Blender", latest.blender.checkedAt),
    comfy: withLatest(comfy, latest.comfy.latest, "ComfyUI", latest.comfy.checkedAt),
  };
}

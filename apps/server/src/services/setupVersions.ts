import fs from "node:fs";
import { SETUP_DEPS, type DepStatus, type SetupDep, type Settings } from "@morpheflow/spec";

/** Setup status before newest-version comparison is attached. */
export type FoundStatus = Omit<DepStatus, "latestVersion" | "latestCheckedAt" | "updateAvailable">;
import { VERSIONS_CACHE_FILE } from "../constants/files.ts";
import { LATEST_VERSION_SOURCES, UPDATE_CHECK_DAYS } from "../constants/setup.ts";
import { fetchJson } from "../lib/fetchJson.ts";
import { log } from "../lib/logger.ts";
import { fromRoot } from "../lib/paths.ts";
import { getSettings } from "./settingsStore.ts";

/** Newest known version per program and when it was looked up; saved in `config/versions.local.json`. */
type VersionCache = Record<SetupDep, { latest: string | null; checkedAt: string | null }>;

const EMPTY_CACHE: VersionCache = {
  blender: { latest: null, checkedAt: null },
  comfy: { latest: null, checkedAt: null },
};

const cachePath = () => fromRoot(VERSIONS_CACHE_FILE);

/**
 * Compares dotted versions numerically ("3.10" > "3.9").
 * @param a - First dotted version string.
 * @param b - Second dotted version string.
 * @returns Negative if a < b, 0 if equal, positive if a > b.
 */
export function compareVersions(a: string, b: string): number {
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

/** Newest Blender release, from the official release listing (e.g. "5.2.2"). */
async function latestBlender(): Promise<string | null> {
  const res = await fetch(LATEST_VERSION_SOURCES.blender, { signal: AbortSignal.timeout(15_000) });
  const lines = [...(await res.text()).matchAll(/href="Blender(\d+\.\d+)\/"/g)].map(
    (m) => m[1] ?? "",
  );
  const newestLine = lines.sort(compareVersions).at(-1);
  if (!newestLine) return null;
  const page = await (
    await fetch(`${LATEST_VERSION_SOURCES.blender}Blender${newestLine}/`, {
      signal: AbortSignal.timeout(15_000),
    })
  ).text();
  const patches = [...page.matchAll(/blender-(\d+\.\d+\.\d+)-windows-x64\.zip/g)].map(
    (m) => m[1] ?? "",
  );
  return patches.sort(compareVersions).at(-1) ?? newestLine;
}

/** Newest ComfyUI release, from its official GitHub releases (e.g. "0.38.0"). */
async function latestComfy(): Promise<string | null> {
  const release = await fetchJson<{ tag_name?: string }>(
    LATEST_VERSION_SOURCES.comfy,
    { headers: { "User-Agent": "morpheflow" } },
    15_000,
  );
  return release.tag_name?.replace(/^v/, "") ?? null;
}

const FETCH_LATEST: Record<SetupDep, () => Promise<string | null>> = {
  blender: latestBlender,
  comfy: latestComfy,
};

function loadVersionCache(): VersionCache {
  try {
    return {
      ...EMPTY_CACHE,
      ...(JSON.parse(fs.readFileSync(cachePath(), "utf8")) as Partial<VersionCache>),
    };
  } catch {
    return structuredClone(EMPTY_CACHE);
  }
}

const localDay = (d: Date) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;

/**
 * Is an automatic newest-version lookup due? Based on today's date and the user's setting.
 * @param checkedAt - Last lookup (ISO), or null if never.
 * @param mode - Settings → General → "Check for new versions".
 * @param now - Current time (injectable for tests).
 * @returns True when a new lookup should run.
 */
export function isUpdateCheckDue(
  checkedAt: string | null,
  mode: Settings["app"]["updateCheck"],
  now = new Date(),
): boolean {
  if (mode === "manual") return false;
  if (!checkedAt) return true;
  const last = new Date(checkedAt);
  if (mode === "daily") return localDay(last) !== localDay(now);
  return now.getTime() - last.getTime() >= UPDATE_CHECK_DAYS.weekly * 24 * 60 * 60_000;
}

/**
 * Newest versions of both programs. Looks them up only when due by date (or forced).
 * @param force - Ignore the schedule and look up now.
 * @returns Cached or refreshed latest release versions.
 */
export async function latestVersions(force: boolean): Promise<VersionCache> {
  const cache = loadVersionCache();
  const mode = getSettings().app.updateCheck;
  const due = SETUP_DEPS.filter((dep) => force || isUpdateCheckDue(cache[dep].checkedAt, mode));
  if (due.length === 0) return cache;

  await Promise.all(
    due.map(async (dep) => {
      try {
        cache[dep] = { latest: await FETCH_LATEST[dep](), checkedAt: new Date().toISOString() };
      } catch (err) {
        log.warn(
          `Couldn't look up the newest ${dep} version`,
          err instanceof Error ? err.message : err,
        );
      }
    }),
  );
  fs.writeFileSync(cachePath(), JSON.stringify(cache, null, 2));
  return cache;
}

/**
 * Adds newest-version info. Versions compare at the installed precision.
 * @param found - What the check found.
 * @param latest - Newest release, or null.
 * @param name - Program name for the message.
 * @param checkedAt - ISO timestamp of the lookup, or null.
 * @returns Full dependency status with update flag.
 */
export function withLatest(
  found: FoundStatus,
  latest: string | null,
  name: string,
  checkedAt: string | null = null,
): DepStatus {
  const installed = found.version;
  const comparable =
    installed && latest ? latest.split(".").slice(0, installed.split(".").length).join(".") : null;
  const updateAvailable =
    found.state === "ok" &&
    !!installed &&
    !!comparable &&
    compareVersions(installed, comparable) < 0;
  let message = found.message;
  if (updateAvailable) {
    message = `${name} ${installed} is installed; ${latest} is the newest version.`;
  }
  return { ...found, latestVersion: latest, latestCheckedAt: checkedAt, updateAvailable, message };
}

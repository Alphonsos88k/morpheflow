import { create } from "zustand";
import type { CustomModelInfo, StabilityMatrixStatusResponse } from "@morpheflow/spec";
import { api } from "../lib/api.ts";
import { useSessionStore } from "./sessionStore.ts";
import { useSettingsStore } from "./settingsStore.ts";

/** Stable empty fallback array for Zustand selectors when Stability Matrix is disabled. */
export const EMPTY_CUSTOM_MODELS: readonly CustomModelInfo[] = [];

interface CustomModelStore {
  enabled: boolean;
  detectedDir: string | null;
  comfyDir: string | null;
  checkpoints: CustomModelInfo[];
  loras: CustomModelInfo[];
  loading: boolean;
  /** Loads Stability Matrix status and custom models from the server. */
  load: (refresh?: boolean) => Promise<void>;
}

let latestLoadId = 0;

/**
 * Zustand store holding 3rd-party Stability Matrix ComfyUI & custom/distilled model discovery.
 * @returns Stability Matrix detection status and custom model lists.
 */
export const useCustomModelStore = create<CustomModelStore>((set) => ({
  enabled: false,
  detectedDir: null,
  comfyDir: null,
  checkpoints: [],
  loras: [],
  loading: false,

  load: async (refresh = false) => {
    const reqId = ++latestLoadId;
    set({ loading: true });
    try {
      const res = await api.get<StabilityMatrixStatusResponse>(
        `/comfy/stability-matrix${refresh ? "?refresh=1" : ""}`,
      );
      if (reqId !== latestLoadId) return;
      set({
        enabled: res.enabled,
        detectedDir: res.detectedDir,
        comfyDir: res.comfyDir,
        checkpoints: res.checkpoints,
        loras: res.loras,
        loading: false,
      });
      if (refresh) await useSettingsStore.getState().load();
    } catch {
      if (reqId !== latestLoadId) return;
      set({
        enabled: false,
        detectedDir: null,
        comfyDir: null,
        checkpoints: [],
        loras: [],
        loading: false,
      });
    }
  },
}));

/**
 * Resolves the active custom checkpoint when Stability Matrix models are loaded.
 * @param customCheckpoint - Optional saved checkpoint filename from `SceneSpec`.
 * @returns Active `CustomModelInfo`, or null when Stability Matrix custom mode is inactive.
 */
export function resolveActiveCustomModel(customCheckpoint?: string): CustomModelInfo | null {
  const { enabled, checkpoints } = useCustomModelStore.getState();
  if (!enabled || checkpoints.length === 0) return null;
  return checkpoints.find((m) => m.fileName === customCheckpoint) ?? checkpoints[0] ?? null;
}

/**
 * Synchronizes `session.scene.customCheckpoint` and `session.scene.modelFamily` with the
 * active Stability Matrix model before running AI or ComfyUI steps.
 * @param fromStep - Optional step to mark downstream steps outdated from.
 * @returns Active custom model, or null when Stability Matrix is inactive.
 */
export function syncActiveCustomModel(fromStep?: "clarify" | "enhance"): CustomModelInfo | null {
  const { session, updateScene } = useSessionStore.getState();
  const active = resolveActiveCustomModel(session.scene.customCheckpoint);
  if (!active) return null;
  if (
    session.scene.customCheckpoint !== active.fileName ||
    session.scene.modelFamily !== active.modelFamily
  ) {
    updateScene({ customCheckpoint: active.fileName, modelFamily: active.modelFamily }, fromStep);
  }
  return active;
}

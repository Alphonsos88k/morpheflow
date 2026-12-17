import { useEffect } from "react";
import type { CustomModelInfo } from "@morpheflow/spec";
import { ModelCardSelect } from "../../components/ui/index.ts";
import {
  EMPTY_CUSTOM_MODELS,
  resolveActiveCustomModel,
  syncActiveCustomModel,
  useCustomModelStore,
} from "../../stores/customModelStore.ts";
import { useSessionStore } from "../../stores/sessionStore.ts";

/** Props for the shared Stability Matrix model picker shown in Clarify and Enhance steps. */
export interface CustomModelPickerProps {
  /** Which downstream boundary to invalidate when switching models. */
  fromStep: "clarify" | "enhance";
  /** Optional extra callback after updating the selected custom model. */
  onModelChange?: (model: CustomModelInfo) => void;
  /** Optional caption explaining base family locking. */
  caption?: string;
}

/**
 * Shared hook resolving the active Stability Matrix checkpoint state without unstable array literals.
 * @returns Whether custom mode is active, checkpoint list, and the active model.
 */
export function useCustomModelState(): {
  customMode: boolean;
  checkpoints: readonly CustomModelInfo[];
  activeCustom: CustomModelInfo | null;
} {
  const smEnabled = useCustomModelStore((s) => s.enabled);
  const checkpoints = useCustomModelStore((s) => s.checkpoints);
  const customCheckpoint = useSessionStore((s) => s.session.scene.customCheckpoint);
  const customMode = smEnabled && checkpoints.length > 0;
  const activeCustom = resolveActiveCustomModel(customCheckpoint);
  return {
    customMode,
    checkpoints: customMode ? checkpoints : EMPTY_CUSTOM_MODELS,
    activeCustom,
  };
}

/**
 * Card-style Stability Matrix checkpoint selector that keeps `scene.customCheckpoint`
 * and `scene.modelFamily` synchronized when Stability Matrix is active.
 * @param props - Step invalidation target, optional change hook, and caption text.
 * @returns Model selector block or null when Stability Matrix custom mode is inactive.
 */
export function CustomModelPicker({ fromStep, onModelChange, caption }: CustomModelPickerProps) {
  const { updateScene, session } = useSessionStore();
  const { customMode, checkpoints, activeCustom } = useCustomModelState();
  const { customCheckpoint, modelFamily } = session.scene;

  useEffect(() => {
    if (
      customMode &&
      activeCustom &&
      (customCheckpoint !== activeCustom.fileName || modelFamily !== activeCustom.modelFamily)
    ) {
      syncActiveCustomModel(fromStep);
    }
  }, [customMode, activeCustom, customCheckpoint, modelFamily, fromStep]);

  if (!customMode || !activeCustom) return null;

  return (
    <div className="flex flex-col gap-1">
      <ModelCardSelect
        ariaLabel="Custom Stability Matrix model"
        value={activeCustom.fileName}
        models={[...checkpoints]}
        onChange={(m) => {
          updateScene({ customCheckpoint: m.fileName, modelFamily: m.modelFamily }, fromStep);
          onModelChange?.(m);
        }}
      />
      <span className="text-[11px] text-muted/80">
        {caption ??
          `Using custom Stability Matrix model (base family locked to ${activeCustom.modelFamily}).`}
      </span>
    </div>
  );
}

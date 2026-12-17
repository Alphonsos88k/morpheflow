import type { PublicSettings } from "@morpheflow/spec";
import { Button, PathField, TextField, Toggle } from "../../../components/ui/index.ts";
import { PATH_FILTERS } from "../../../lib/pickPath.ts";
import { launchService } from "../../../lib/services.ts";
import { useCustomModelStore } from "../../../stores/customModelStore.ts";
import { useSettingsStore } from "../../../stores/settingsStore.ts";
import { VersionRow } from "../VersionRow.tsx";
import { SectionTitle } from "./SectionTitle.tsx";
import type { SectionProps } from "./types.ts";

interface MatrixBlockProps {
  draft: PublicSettings;
  onPatch: (patch: Partial<PublicSettings["comfy"]>) => void;
}

function StabilityMatrixFields({ draft, onPatch }: MatrixBlockProps) {
  const { detectedDir, comfyDir, checkpoints, loras, loading, load } = useCustomModelStore();
  const savedSettings = useSettingsStore((s) => s.settings);

  const scanStabilityMatrix = async () => {
    const prevWorking = savedSettings?.comfy.workingDir ?? "";
    const workingEdited = draft.comfy.workingDir !== prevWorking;
    const ok = await useSettingsStore.getState().save({
      comfy: {
        stabilityMatrixEnabled: draft.comfy.stabilityMatrixEnabled,
        stabilityMatrixDir: draft.comfy.stabilityMatrixDir,
        promptAssistEnabled: draft.comfy.promptAssistEnabled,
      },
    });
    if (!ok) return;
    await load(true);
    const saved = useSettingsStore.getState().settings?.comfy;
    if (!saved) return;
    const nextPatch: Partial<PublicSettings["comfy"]> = {};
    if (saved.stabilityMatrixDir && draft.comfy.stabilityMatrixDir !== saved.stabilityMatrixDir) {
      nextPatch.stabilityMatrixDir = saved.stabilityMatrixDir;
    }
    if (!workingEdited && saved.workingDir && draft.comfy.workingDir !== saved.workingDir) {
      nextPatch.workingDir = saved.workingDir;
    }
    if (Object.keys(nextPatch).length > 0) onPatch(nextPatch);
  };

  const toggleMatrix = (stabilityMatrixEnabled: boolean) => {
    const patch: Partial<PublicSettings["comfy"]> = { stabilityMatrixEnabled };
    if (!stabilityMatrixEnabled && comfyDir && draft.comfy.workingDir === comfyDir) {
      patch.workingDir = "";
    }
    onPatch(patch);
  };

  return (
    <div className="flex flex-col gap-3 border-b border-line pb-5">
      <SectionTitle
        title="3rd-party compatibility (3rdparty/)"
        aside={
          draft.comfy.stabilityMatrixEnabled && (
            <Button size="sm" busy={loading} onClick={() => void scanStabilityMatrix()}>
              Scan &amp; refresh ComfyUI
            </Button>
          )
        }
      />
      <div className="flex flex-wrap items-center gap-3">
        <Toggle
          label="Enable Stability Matrix"
          checked={draft.comfy.stabilityMatrixEnabled}
          onChange={toggleMatrix}
          title="Auto-locate Stability Matrix ComfyUI & custom models on your PC/SSD instead of base models"
        />
        <Toggle
          label="Civitai SFW Prompt Assist"
          checked={draft.comfy.promptAssistEnabled}
          onChange={(promptAssistEnabled) => onPatch({ promptAssistEnabled })}
          title="Default Prompt Assist toggle when using custom models on Enhanced prompt"
        />
      </div>
      {draft.comfy.stabilityMatrixEnabled && (
        <>
          <PathField
            kind="folder"
            label="Stability Matrix folder"
            value={draft.comfy.stabilityMatrixDir}
            onChange={(stabilityMatrixDir) => onPatch({ stabilityMatrixDir })}
            placeholder="Auto-detect across PC / SSD (e.g. E:\AI\StabilityMatrix)"
            hint="Root or Data folder. Empty = auto-detect on refresh."
          />
          <p className="text-[11px] text-muted">
            {detectedDir
              ? `Detected: ${detectedDir} · ${checkpoints.length} checkpoints · ${loras.length} LoRAs${comfyDir ? ` · ComfyUI: ${comfyDir}` : ""}`
              : "Click Scan & refresh ComfyUI (or Save) to detect Stability Matrix and its custom models."}
          </p>
        </>
      )}
    </div>
  );
}

/** ComfyUI address, 3rdparty Stability Matrix integration, launch command, and checkpoint. */
export function ComfySection({ draft, setDraft }: SectionProps) {
  const set = (patch: Partial<PublicSettings["comfy"]>) =>
    setDraft({ ...draft, comfy: { ...draft.comfy, ...patch } });

  return (
    <div className="flex flex-col gap-6">
      <StabilityMatrixFields draft={draft} onPatch={set} />
      <TextField
        label="ComfyUI URL"
        value={draft.comfy.url}
        onChange={(url) => set({ url })}
        hint="Portable: http://127.0.0.1:8188 · Desktop: often :8000"
      />
      <PathField
        kind="folder"
        label="ComfyUI folder"
        value={draft.comfy.workingDir}
        onChange={(workingDir) => set({ workingDir })}
        placeholder="C:\ComfyUI_windows_portable"
        hint="Portable (run_nvidia_gpu.bat / run_cpu.bat), git install (main.py), or Stability Matrix ComfyUI"
      />
      <VersionRow dep="comfy" />
      <PathField
        kind="file"
        filter={PATH_FILTERS.launcher}
        quote
        label="Launch command (optional)"
        value={draft.comfy.launchCommand}
        onChange={(launchCommand) => set({ launchCommand })}
        placeholder="auto-detect"
        hint="Empty = auto-detect from Stability Matrix, the folder above, or ComfyUI Desktop"
      />
      <TextField
        label="Checkpoint"
        value={draft.comfy.checkpoint}
        onChange={(checkpoint) => set({ checkpoint })}
        hint="Empty = selected custom model or first installed checkpoint"
      />
      <PathField
        kind="file"
        filter={PATH_FILTERS.json}
        label="Workflow template"
        value={draft.comfy.workflowTemplate}
        onChange={(workflowTemplate) => set({ workflowTemplate })}
        hint="API-format JSON, relative to the project folder"
      />
      <div>
        <Button onClick={() => void launchService("comfy")}>Launch ComfyUI</Button>
      </div>
    </div>
  );
}

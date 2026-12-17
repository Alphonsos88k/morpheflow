import { STEP_DEFS } from "@morpheflow/spec";
import { toast } from "../../components/ui/toastStore.ts";
import { KEYBINDS, goToStepCombo } from "../../constants/keybinds.ts";
import { api, messageOf } from "../../lib/api.ts";
import { launchService } from "../../lib/services.ts";
import { useModelStore } from "../../stores/modelStore.ts";
import { useSessionStore } from "../../stores/sessionStore.ts";
import { useSetupStore } from "../../stores/setupStore.ts";
import { useUiStore } from "../../stores/uiStore.ts";
import {
  approvePlanAndBuild,
  confirmClarifyAndContinue,
  confirmComfyAndContinue,
  confirmEnhanceAndContinue,
  isBlenderRunning,
  isRunning,
  runPipeline,
  stopBlenderRun,
  undoBlenderRun,
} from "../run/runPipeline.ts";

/** One action surfaced in the Ctrl+K palette and optional global keybind. */
export interface Command {
  id: string;
  title: string;
  /** Palette grouping, e.g. "Steps". */
  group: string;
  /** Shortcut from KEYBINDS, if any. */
  combo?: string;
  run: () => void;
  /** Also fire while typing in a text field (for Ctrl-combos). Defaults to true for combos with Ctrl. */
  inInputs?: boolean;
  /** Optional guard; command only fires and lists when true. */
  when?: () => boolean;
}

/** Confirms the active Workflow A step (Clarify, Enhanced prompt, ComfyUI, or Build plan). */
function confirmCurrentStep(): void {
  const { session } = useSessionStore.getState();
  const step = session.currentStep;
  if (step === "clarify") void confirmClarifyAndContinue();
  else if (step === "enhance") void confirmEnhanceAndContinue();
  else if (step === "comfy") void confirmComfyAndContinue();
  else if (step === "plan") void approvePlanAndBuild();
}

/**
 * Every action the app offers, used by both the Ctrl+K palette and global keyboard shortcuts.
 * Add new actions here so they're searchable and bindable in one place.
 * @returns List of app commands.
 */
export function useCommands(): Command[] {
  const ui = useUiStore();
  const session = useSessionStore();
  const refreshModels = useModelStore((s) => s.refresh);
  const { currentStep, steps, scene, results } = session.session;
  const blendRunning = isBlenderRunning(steps);
  const anyRunning = isRunning(steps);
  const hasBackups = results.blendVersions.length > 0;
  const hasPrompt = Boolean(scene.prompt.trim());
  const canConfirmStep =
    !anyRunning &&
    ((currentStep === "clarify" && hasPrompt) ||
      (currentStep === "enhance" && hasPrompt) ||
      (currentStep === "comfy" && (hasPrompt || Boolean(scene.comfy?.positive.trim()))) ||
      (currentStep === "plan" && hasPrompt && !blendRunning));

  return [
    {
      id: "palette",
      title: "Command palette",
      group: "App",
      combo: KEYBINDS.commandPalette,
      run: () => {
        if (!ui.settingsOpen) ui.setPaletteOpen(!ui.paletteOpen);
      },
    },
    {
      id: "settings",
      title: "Open settings",
      group: "App",
      combo: KEYBINDS.toggleSettings,
      run: () => ui.setSettingsOpen(true),
    },
    {
      id: "shutdown-server",
      title: "Stop morpheFlow server",
      group: "App",
      run: () => {
        void api
          .post("/system/shutdown")
          .then(() =>
            toast({ kind: "info", message: "morpheFlow server stopped. You can close this tab." }),
          )
          .catch((err) => toast({ kind: "error", message: messageOf(err) }));
      },
    },
    {
      id: "save",
      title: "Save session",
      group: "Session",
      combo: KEYBINDS.saveSession,
      run: () => void session.save(),
    },
    {
      id: "new",
      title: "New session",
      group: "Session",
      run: () => void session.save().then(session.newSession),
    },
    {
      id: "build",
      title: "Build (run prompt)",
      group: "Session",
      run: () => void runPipeline(),
      when: () => hasPrompt && !anyRunning,
    },
    {
      id: "confirm-step",
      title: "Confirm step and continue",
      group: "Steps",
      combo: KEYBINDS.confirmStep,
      run: confirmCurrentStep,
      when: () => canConfirmStep,
    },
    {
      id: "stop-run",
      title: "Stop Blender run",
      group: "Blender",
      combo: KEYBINDS.stopRun,
      inInputs: true,
      run: () => void stopBlenderRun(),
      when: () => blendRunning,
    },
    {
      id: "undo-blend",
      title: "Revert to previous .blend backup",
      group: "Blender",
      combo: KEYBINDS.undoBlend,
      inInputs: false,
      run: () => void undoBlenderRun(),
      when: () =>
        (currentStep === "build" || currentStep === "iterate") && hasBackups && !blendRunning,
    },
    {
      id: "prev",
      title: "Previous step",
      group: "Steps",
      combo: KEYBINDS.prevStep,
      run: () => session.goRelative(-1),
    },
    {
      id: "next",
      title: "Next step",
      group: "Steps",
      combo: KEYBINDS.nextStep,
      run: () => session.goRelative(1),
    },
    ...STEP_DEFS.map((step, i) => ({
      id: `go-${step.id}`,
      title: `Go to ${i + 1}. ${step.name}`,
      group: "Steps",
      combo: goToStepCombo(i),
      run: () => session.goTo(step.id),
    })),
    {
      id: "toggle-rail",
      title: "Collapse / expand step list",
      group: "Steps",
      combo: KEYBINDS.toggleRail,
      run: () => ui.toggleRail(),
    },
    {
      id: "toggle-comfy",
      title: "Toggle ComfyUI step",
      group: "Steps",
      combo: KEYBINDS.toggleComfy,
      run: () => session.toggleStep("comfy"),
    },
    {
      id: "launch-comfy",
      title: "Launch ComfyUI",
      group: "Services",
      run: () => void launchService("comfy"),
    },
    {
      id: "launch-blender",
      title: "Launch Blender",
      group: "Services",
      run: () => void launchService("blender"),
    },
    {
      id: "refresh-models",
      title: "Refresh model lists",
      group: "Services",
      run: () => void refreshModels(),
    },
    {
      id: "check-updates",
      title: "Check for Blender / ComfyUI updates",
      group: "Services",
      run: () => void useSetupStore.getState().checkUpdates(),
    },
    {
      id: "check-setup",
      title: "Check setup (find Blender / ComfyUI)",
      group: "Services",
      run: () => {
        useSetupStore.getState().unsnoozeAll();
        void useSetupStore.getState().check();
      },
    },
  ];
}

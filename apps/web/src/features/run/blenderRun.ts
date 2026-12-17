import type {
  BlenderRunResponse,
  BlenderUndoResponse,
  Session,
  SuggestionsResponse,
} from "@morpheflow/spec";
import { toast } from "../../components/ui/toastStore.ts";
import { ApiRequestError, api, messageOf } from "../../lib/api.ts";
import { useSessionStore } from "../../stores/sessionStore.ts";
import { reportServiceFailure } from "./runErrors.ts";

const store = () => useSessionStore.getState();

/** True while Blender is busy with either Step 7 (Build) or Step 8 (Iterate). */
export const isBlenderRunning = (steps: Session["steps"] = store().session.steps): boolean =>
  steps.build.status === "running" || steps.iterate.status === "running";

/** True when the backend returned HTTP 409 because the user stopped the Blender run. */
const wasStoppedByUser = (err: unknown): boolean =>
  err instanceof ApiRequestError && err.status === 409 && /stopped/i.test(err.message);

/** Step 7: runs the Blender agent on the Scene Spec + approved Build Plan. */
export async function runBuildStep(): Promise<void> {
  const { session, setStepStatus, setResults, addUsage } = store();
  if (!session.scene.prompt.trim() || isBlenderRunning(session.steps)) return;
  const sessionId = session.id;
  const prevStatus = session.steps.build.status;
  setStepStatus("build", "running");
  try {
    const res = await api.post<BlenderRunResponse>("/blender/run", {
      prompt: session.scene.prompt,
      sessionId,
      scene: session.scene,
      buildPlan: session.results.buildPlan,
      mode: "build",
    });
    if (store().session.id !== sessionId) return;
    const versions = store().session.results.blendVersions;
    setResults({
      buildSteps: res.steps,
      buildText: res.finalText,
      viewportScreenshot: res.screenshot ?? store().session.results.viewportScreenshot,
      blendVersions: res.blendVersion ? [...versions, res.blendVersion] : versions,
    });
    addUsage([res.usage]);
    setStepStatus("build", "done");
    await runSuggestionsStep(true);
    await store().save();
  } catch (err) {
    if (store().session.id !== sessionId) return;
    if (wasStoppedByUser(err)) {
      setStepStatus("build", prevStatus === "running" ? "idle" : prevStatus);
      return;
    }
    setStepStatus("build", "error");
    reportServiceFailure(err, "blender", () => void runBuildStep());
  }
}

/**
 * Step 8: sends one incremental edit instruction to the Blender agent.
 * @param instruction - User's incremental edit prompt.
 */
export async function runIterateStep(instruction: string): Promise<void> {
  const trimmed = instruction.trim();
  const { session, setStepStatus, setResults, addUsage } = store();
  if (!trimmed || isBlenderRunning(session.steps)) return;
  const sessionId = session.id;
  const prevStatus = session.steps.iterate.status;
  setStepStatus("iterate", "running");
  try {
    const res = await api.post<BlenderRunResponse>("/blender/run", {
      prompt: trimmed,
      sessionId,
      scene: session.scene,
      mode: "iterate",
    });
    if (store().session.id !== sessionId) return;
    const current = store().session.results;
    setResults({
      iterations: [
        ...current.iterations,
        {
          instruction: trimmed,
          summary: res.finalText,
          steps: res.steps,
          at: new Date().toISOString(),
        },
      ],
      viewportScreenshot: res.screenshot ?? current.viewportScreenshot,
      blendVersions: res.blendVersion
        ? [...current.blendVersions, res.blendVersion]
        : current.blendVersions,
    });
    addUsage([res.usage]);
    setStepStatus("iterate", "done");
    await runSuggestionsStep(true);
    await store().save();
  } catch (err) {
    if (store().session.id !== sessionId) return;
    if (wasStoppedByUser(err)) {
      setStepStatus("iterate", prevStatus === "running" ? "idle" : prevStatus);
      return;
    }
    setStepStatus("iterate", "error");
    reportServiceFailure(err, "blender", () => void runIterateStep(trimmed));
  }
}

/**
 * Step 8: fetches 3–5 one-edit suggestion chips for the current scene.
 * @param quiet - Suppress error toasts for background refreshes after builds.
 */
export async function runSuggestionsStep(quiet = false): Promise<void> {
  const { session, setResults, addUsage } = store();
  const { scene, results } = session;
  const sessionId = session.id;
  const sceneSummary = [scene.subject || scene.prompt, scene.style?.label, scene.environment]
    .filter(Boolean)
    .join(" · ");
  if (!sceneSummary.trim()) return;
  try {
    const res = await api.post<SuggestionsResponse>("/workflow/suggestions", {
      sceneSummary,
      recentEdits: results.iterations.map((it) => it.instruction),
    });
    if (store().session.id !== sessionId) return;
    setResults({ iterateSuggestions: res.data.suggestions });
    addUsage(res.usage);
  } catch (err) {
    if (!quiet && store().session.id === sessionId) {
      toast({ kind: "error", message: messageOf(err) });
    }
  }
}

/** Stops an active Blender agent run (Esc). */
export async function stopBlenderRun(): Promise<void> {
  try {
    const { stopped } = await api.post<{ stopped: boolean }>("/blender/stop");
    if (stopped) toast({ kind: "info", message: "Stopped Blender run." });
  } catch (err) {
    toast({ kind: "error", message: messageOf(err) });
  }
}

/** Reverts Blender to the latest saved `.blend` backup (Ctrl+Z). */
export async function undoBlenderRun(): Promise<void> {
  const { session, setResults } = store();
  if (isBlenderRunning(session.steps)) return;
  const sessionId = session.id;
  try {
    const res = await api.post<BlenderUndoResponse>("/blender/undo", { sessionId });
    if (store().session.id !== sessionId) return;
    setResults({ blendVersions: res.remainingVersions });
    const name = res.restoredVersion.split("/").at(-1) ?? res.restoredVersion;
    toast({ kind: "info", message: `Reverted to ${name}.` });
    await store().save();
  } catch (err) {
    if (store().session.id === sessionId) toast({ kind: "error", message: messageOf(err) });
  }
}

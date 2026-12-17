import type {
  BuildPlanResponse,
  ClarifyResponse,
  ComfyGenerateResponse,
  EnhanceResponse,
  Session,
} from "@morpheflow/spec";
import { api } from "../../lib/api.ts";
import { resolveActiveCustomModel, syncActiveCustomModel } from "../../stores/customModelStore.ts";
import { useSessionStore } from "../../stores/sessionStore.ts";
import { isBlenderRunning, runBuildStep } from "./blenderRun.ts";
import { reportAiFailure, reportServiceFailure, skipStep } from "./runErrors.ts";

export {
  isBlenderRunning,
  runBuildStep,
  runIterateStep,
  runSuggestionsStep,
  stopBlenderRun,
  undoBlenderRun,
} from "./blenderRun.ts";

const store = () => useSessionStore.getState();

/** Step 2: asks Clarify Q&As and twist suggestions for the raw prompt. */
export async function runClarifyStep(): Promise<void> {
  syncActiveCustomModel();
  const { session, setStepStatus, setResults, addUsage } = store();
  if (!session.scene.prompt.trim()) return;
  const sessionId = session.id;
  setStepStatus("clarify", "running");
  try {
    const res = await api.post<ClarifyResponse>("/workflow/clarify", {
      prompt: session.scene.prompt,
      modelFamily: session.scene.modelFamily,
    });
    if (store().session.id !== sessionId) return;
    setResults({
      clarifyQuestions: res.data.questions,
      clarifySuggestions: res.data.suggestions,
      clarifyAnswers: {},
    });
    addUsage(res.usage);
    setStepStatus("clarify", "done");
  } catch (err) {
    if (store().session.id !== sessionId) return;
    setStepStatus("clarify", "error");
    reportAiFailure(
      err,
      () => void runClarifyStep(),
      () => skipStep("clarify", () => void confirmClarifyAndContinue()),
    );
  }
}

/** Step 3: writes an image-generation prompt and Scene Spec summary from idea + answers. */
export async function runEnhanceStep(): Promise<void> {
  syncActiveCustomModel();
  const { session, setStepStatus, updateScene, addUsage } = store();
  if (!session.scene.prompt.trim()) return;
  const sessionId = session.id;
  setStepStatus("enhance", "running");
  try {
    const answers = session.results.clarifyQuestions
      .map((q, i) => ({
        question: q.question,
        answer: session.results.clarifyAnswers[String(i)] ?? "",
      }))
      .filter((a) => a.answer.trim().length > 0);
    const res = await api.post<EnhanceResponse>("/workflow/enhance", {
      prompt: session.scene.prompt,
      answers,
      modelFamily: session.scene.modelFamily,
    });
    const fresh = store().session;
    if (fresh.id !== sessionId) return;
    updateScene(
      {
        subject: res.data.scene.subject,
        style: { label: res.data.scene.style, rules: fresh.scene.style?.rules ?? [] },
        environment: res.data.scene.environment,
        lighting: res.data.scene.lighting,
        camera: res.data.scene.camera,
        palette: res.data.scene.palette,
        comfy: {
          positive: res.data.positive,
          negative: res.data.negative,
          loras: fresh.scene.comfy?.loras ?? [],
        },
      },
      "enhance",
    );
    addUsage(res.usage);
    setStepStatus("enhance", "done");
  } catch (err) {
    if (store().session.id !== sessionId) return;
    setStepStatus("enhance", "error");
    reportAiFailure(
      err,
      () => void runEnhanceStep(),
      () => skipStep("enhance", () => void confirmEnhanceAndContinue()),
    );
  }
}

/** Step 4: generates ComfyUI concept images using the enhanced prompt (or raw prompt fallback). */
export async function runComfyStep(): Promise<void> {
  syncActiveCustomModel();
  const { session, setStepStatus, setResults } = store();
  const positive = session.scene.comfy?.positive.trim() || session.scene.prompt;
  if (!positive.trim()) return;
  const sessionId = session.id;
  setStepStatus("comfy", "running");
  try {
    const checkpoint = resolveActiveCustomModel(session.scene.customCheckpoint)?.fileName;
    const res = await api.post<ComfyGenerateResponse>("/comfy/generate", {
      positive,
      negative: session.scene.comfy?.negative ?? "",
      loras: session.scene.comfy?.loras ?? [],
      checkpoint,
    });
    if (store().session.id !== sessionId) return;
    setResults({ comfyImages: res.images });
    setStepStatus("comfy", "done");
  } catch (err) {
    if (store().session.id !== sessionId) return;
    setStepStatus("comfy", "error");
    reportServiceFailure(
      err,
      "comfy",
      () => void runComfyStep(),
      () => skipStep("comfy", () => void confirmComfyAndContinue()),
    );
  }
}

/** Step 6: writes the Blender build plan from the current Scene Spec. */
export async function runPlanStep(): Promise<void> {
  const { session, setStepStatus, setBuildPlan, addUsage, goTo } = store();
  if (!session.scene.prompt.trim()) return;
  const sessionId = session.id;
  setStepStatus("plan", "running");
  try {
    const res = await api.post<BuildPlanResponse>("/workflow/plan", { scene: session.scene });
    if (store().session.id !== sessionId) return;
    const autoApprove = store().session.results.autoApprovePlan && !isBlenderRunning();
    setBuildPlan(res.plan, autoApprove);
    addUsage([res.usage]);
    setStepStatus("plan", "done");
    if (autoApprove) {
      goTo("build");
      await runBuildStep();
    }
  } catch (err) {
    if (store().session.id !== sessionId) return;
    setStepStatus("plan", "error");
    reportAiFailure(err, () => void runPlanStep());
  }
}

/** Confirms Clarify (Step 2) and advances to Enhanced prompt, ComfyUI, or Build plan. */
export async function confirmClarifyAndContinue(): Promise<void> {
  const { session, setStepStatus, goTo } = store();
  if (session.steps.clarify.enabled) setStepStatus("clarify", "done");
  if (session.steps.enhance.enabled) {
    goTo("enhance");
    if (!session.scene.comfy?.positive || session.steps.enhance.status === "outdated") {
      await runEnhanceStep();
    }
  } else if (session.steps.comfy.enabled) {
    goTo("comfy");
    if (session.results.comfyImages.length === 0 || session.steps.comfy.status === "outdated") {
      await runComfyStep();
    }
  } else {
    goTo("plan");
    if (!session.results.buildPlan || session.steps.plan.status === "outdated") {
      await runPlanStep();
    }
  }
  await store().save();
}

/** Confirms Enhanced prompt (Step 3) and advances to ComfyUI (if enabled) or Build plan. */
export async function confirmEnhanceAndContinue(): Promise<void> {
  const { session, setStepStatus, goTo } = store();
  if (session.steps.enhance.enabled) setStepStatus("enhance", "done");
  if (session.steps.comfy.enabled) {
    goTo("comfy");
    if (session.results.comfyImages.length === 0 || session.steps.comfy.status === "outdated") {
      await runComfyStep();
    }
  } else {
    goTo("plan");
    if (!session.results.buildPlan || session.steps.plan.status === "outdated") {
      await runPlanStep();
    }
  }
  await store().save();
}

/** Confirms ComfyUI (Step 4) and advances to Build plan, generating a plan if needed. */
export async function confirmComfyAndContinue(): Promise<void> {
  const { session, setStepStatus, goTo } = store();
  if (session.steps.comfy.enabled && session.results.comfyImages.length > 0) {
    setStepStatus("comfy", "done");
  }
  goTo("plan");
  if (!session.results.buildPlan || session.steps.plan.status === "outdated") {
    await runPlanStep();
  }
  await store().save();
}

/** Approves the Build Plan (Step 6), moves to Blender build, and starts building. */
export async function approvePlanAndBuild(): Promise<void> {
  const { session, setBuildPlan, setStepStatus, goTo } = store();
  if (!session.scene.prompt.trim() || isBlenderRunning(session.steps)) return;
  setBuildPlan(session.results.buildPlan, true);
  setStepStatus("plan", "done");
  goTo("build");
  await store().save();
  await runBuildStep();
}

/**
 * Starts Workflow A from the Prompt box: moves to Clarify (or Enhanced prompt / ComfyUI / Build plan
 * if earlier steps are switched off) and runs that step.
 */
export async function runPipeline(): Promise<void> {
  const { session, setStepStatus, goTo } = store();
  if (!session.scene.prompt.trim()) return;
  setStepStatus("prompt", "done");
  if (session.steps.clarify.enabled) {
    goTo("clarify");
    await runClarifyStep();
  } else if (session.steps.enhance.enabled) {
    goTo("enhance");
    await runEnhanceStep();
  } else if (session.steps.comfy.enabled) {
    goTo("comfy");
    await runComfyStep();
  } else {
    goTo("plan");
    await runPlanStep();
  }
  await store().save();
}

/**
 * True while any pipeline step is running.
 * @param steps - Step states map; defaults to current session steps.
 * @returns Whether any step has status `"running"`.
 */
export const isRunning = (steps: Session["steps"] = store().session.steps): boolean =>
  Object.values(steps).some((s) => s.status === "running");

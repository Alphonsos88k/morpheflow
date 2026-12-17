import type { StepId } from "@morpheflow/spec";
import { toast, type ToastAction } from "../../components/ui/toastStore.ts";
import { api, isServiceDown, messageOf } from "../../lib/api.ts";
import { toastServiceDown, type LaunchableService } from "../../lib/services.ts";
import { useSessionStore } from "../../stores/sessionStore.ts";

/**
 * Disables an optional step that failed, resets its error badge, and advances to `onAdvance`
 * if the user is still viewing that step.
 * @param step - Step ID to disable.
 * @param onAdvance - Callback that transitions to the next enabled step.
 */
export function skipStep(step: StepId, onAdvance: () => void): void {
  const store = useSessionStore.getState();
  store.setStepEnabled(step, false);
  if (store.session.steps[step].status === "error") store.setStepStatus(step, "idle");
  if (store.session.currentStep === step) onAdvance();
}

/**
 * Reports a failed external-service step with Launch (when down), Retry, and optional Skip.
 * @param err - Caught error.
 * @param service - External service (`comfy` or `blender`).
 * @param retry - Callback to re-run the step.
 * @param skip - Optional callback to disable and skip the step.
 */
export function reportServiceFailure(
  err: unknown,
  service: LaunchableService,
  retry: () => void,
  skip?: () => void,
): void {
  const actions: ToastAction[] = [{ label: "Retry", onClick: retry }];
  if (skip) actions.push({ label: "Skip", onClick: skip });
  if (isServiceDown(err)) toastServiceDown(service, messageOf(err), actions);
  else toast({ kind: "error", message: messageOf(err), actions });
}

/**
 * Reports an AI step failure with Retry and optional Skip buttons.
 * @param err - Caught error.
 * @param retry - Callback to re-run the step.
 * @param skip - Optional callback to disable and skip the step.
 */
export function reportAiFailure(err: unknown, retry: () => void, skip?: () => void): void {
  const actions: ToastAction[] = [{ label: "Retry", onClick: retry }];
  if (skip) actions.push({ label: "Skip", onClick: skip });
  toast({ kind: "error", message: messageOf(err), actions });
}

/** Stops an active Blender agent run (used cleanly without a noisy error). */
export const isStoppedRunError = (err: unknown): boolean =>
  err instanceof Error && /stopped/i.test(err.message) && !isServiceDown(err);

/** Sends a POST request; small helper to keep step runners focused. */
export const postApi = api.post;

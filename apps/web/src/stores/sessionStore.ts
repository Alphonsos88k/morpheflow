import { create } from "zustand";
import {
  createSession,
  type SceneSpec,
  type Session,
  type StepId,
  type StepStatus,
  type UsageEntry,
} from "@morpheflow/spec";
import { toast } from "../components/ui/toastStore.ts";
import { api, messageOf } from "../lib/api.ts";
import {
  markDownstreamOutdated,
  reachedAfter,
  stepNavigation,
  withStatus,
} from "../features/stepper/stepLogic.ts";

const hasSessionContent = (s: Session): boolean =>
  Boolean(
    s.scene.prompt.trim() || s.results.iterations.length > 0 || s.results.blendVersions.length > 0,
  );

interface SessionStore {
  /** The current session: Scene Spec, step states, results, usage. */
  session: Session;
  /** Changed since the last save. */
  dirty: boolean;
  lastSavedAt: string | null;
  saving: boolean;

  /** Updates the idea text; later finished steps become "outdated". */
  setPrompt: (prompt: string) => void;
  /** Merges fields into the Scene Spec and optionally marks downstream steps outdated. */
  updateScene: (patch: Partial<SceneSpec>, fromStep?: StepId) => void;
  /** Saves the user's answer to one Clarify question and marks downstream steps outdated. */
  setClarifyAnswer: (index: number, answer: string) => void;
  /** Updates the Build Plan text (and optional approval flag), marking downstream outdated on text change. */
  setBuildPlan: (plan: string, approved?: boolean) => void;
  goTo: (step: StepId) => void;
  /**
   * Back (-1) / Next (+1), skipping switched-off steps. Next only goes to steps already reached.
   * Used by the Back/Next buttons and Alt+← / Alt+→.
   */
  goRelative: (delta: 1 | -1) => void;
  /** Switches an optional step on/off. */
  toggleStep: (step: StepId) => void;
  /** Explicitly enables or disables a step. */
  setStepEnabled: (step: StepId, enabled: boolean) => void;
  setStepStatus: (step: StepId, status: StepStatus) => void;
  setResults: (patch: Partial<Session["results"]>) => void;
  addUsage: (entries: UsageEntry[]) => void;
  /** Starts a fresh session (the old one stays saved on disk). */
  newSession: () => void;
  /** Writes the session to outputs/<id>/session.json. */
  save: () => Promise<void>;
}

/**
 * Zustand store holding the active session, dirty/save state, and step mutation helpers.
 * @returns Session state and actions.
 */
export const useSessionStore = create<SessionStore>((set, get) => {
  let inFlightSave: Promise<void> | null = null;

  /** Applies a change to the session and marks it unsaved when appropriate. */
  const change = (fn: (s: Session) => Session, markDirty = true) =>
    set((state) => ({
      session: fn(state.session),
      dirty: markDirty ? true : state.dirty,
    }));

  const persistOnce = async (snapshot: Session) => {
    set({ saving: true });
    try {
      const saved = await api.put<Session>(`/sessions/${snapshot.id}`, snapshot);
      set((state) => {
        if (state.session.id !== snapshot.id) return state;
        return {
          lastSavedAt: saved.updatedAt,
          dirty: state.session === snapshot ? false : state.dirty,
        };
      });
    } catch (err) {
      if (get().session.id === snapshot.id) {
        toast({ kind: "error", message: `Couldn't save session: ${messageOf(err)}` });
      }
    } finally {
      set((state) => (state.session.id === snapshot.id ? { saving: false } : state));
    }
  };

  return {
    session: createSession(),
    dirty: false,
    lastSavedAt: null,
    saving: false,

    setPrompt: (prompt) =>
      change((s) => ({
        ...s,
        scene: { ...s.scene, prompt },
        steps: s.scene.prompt === prompt ? s.steps : markDownstreamOutdated(s.steps, "prompt"),
      })),
    updateScene: (patch, fromStep) =>
      change((s) => {
        const changed = (Object.keys(patch) as (keyof SceneSpec)[]).some(
          (k) => JSON.stringify(s.scene[k]) !== JSON.stringify(patch[k]),
        );
        return {
          ...s,
          scene: { ...s.scene, ...patch },
          steps: fromStep && changed ? markDownstreamOutdated(s.steps, fromStep) : s.steps,
        };
      }),
    setClarifyAnswer: (index, answer) => {
      const key = String(index);
      if ((get().session.results.clarifyAnswers[key] ?? "") === answer) return;
      change((s) => ({
        ...s,
        results: { ...s.results, clarifyAnswers: { ...s.results.clarifyAnswers, [key]: answer } },
        steps: markDownstreamOutdated(s.steps, "clarify"),
      }));
    },
    setBuildPlan: (plan, approved) =>
      change((s) => {
        const planChanged = plan !== s.results.buildPlan;
        const nextApproved = approved ?? (planChanged ? false : s.results.buildPlanApproved);
        if (!planChanged && nextApproved === s.results.buildPlanApproved) return s;
        return {
          ...s,
          results: { ...s.results, buildPlan: plan, buildPlanApproved: nextApproved },
          steps: planChanged ? markDownstreamOutdated(s.steps, "plan") : s.steps,
        };
      }),
    goTo: (step) => {
      const current = get().session;
      if (current.currentStep === step) return;
      change(
        (s) => ({
          ...s,
          currentStep: step,
          maxReachedStep: reachedAfter(s.maxReachedStep, step),
        }),
        hasSessionContent(current) || Boolean(get().lastSavedAt),
      );
    },
    goRelative: (delta) => {
      const nav = stepNavigation(get().session);
      const target = delta === 1 ? (nav.nextReached ? nav.next : null) : nav.back;
      if (target) get().goTo(target);
    },
    toggleStep: (step) => {
      const current = get().session;
      change(
        (s) => ({
          ...s,
          steps: { ...s.steps, [step]: { ...s.steps[step], enabled: !s.steps[step].enabled } },
        }),
        hasSessionContent(current) || Boolean(get().lastSavedAt),
      );
    },
    setStepEnabled: (step, enabled) =>
      change((s) => ({
        ...s,
        steps: { ...s.steps, [step]: { ...s.steps[step], enabled } },
      })),
    setStepStatus: (step, status) =>
      change((s) => ({ ...s, steps: withStatus(s.steps, step, status) })),
    setResults: (patch) => change((s) => ({ ...s, results: { ...s.results, ...patch } })),
    addUsage: (entries) => change((s) => ({ ...s, usage: [...s.usage, ...entries] })),
    newSession: () =>
      set({ session: createSession(), dirty: false, lastSavedAt: null, saving: false }),

    save: async () => {
      const initialId = get().session.id;
      if (inFlightSave) await inFlightSave;
      const { session, dirty } = get();
      if (session.id !== initialId && !dirty) return;
      if (!hasSessionContent(session)) return;
      const task = persistOnce(session).finally(() => {
        if (inFlightSave === task) inFlightSave = null;
      });
      inFlightSave = task;
      await task;
    },
  };
});

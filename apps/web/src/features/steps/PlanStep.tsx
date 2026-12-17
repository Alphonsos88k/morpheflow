import { Button, Card, Kbd, Toggle } from "../../components/ui/index.ts";
import { KEYBINDS, keyLabel } from "../../constants/keybinds.ts";
import { useSessionStore } from "../../stores/sessionStore.ts";
import {
  approvePlanAndBuild,
  isBlenderRunning,
  isRunning,
  runPlanStep,
} from "../run/runPipeline.ts";

/** Step 6: plain-language Blender build plan the user edits and approves before Blender runs. */
export function PlanStep() {
  const { session, setBuildPlan, setResults } = useSessionStore();
  const { status } = session.steps.plan;
  const { buildPlan, autoApprovePlan } = session.results;
  const blendRunning = isBlenderRunning(session.steps);
  const busy = isRunning(session.steps);

  return (
    <Card
      title="Build plan"
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <Toggle
            label="Auto-approve"
            checked={autoApprovePlan}
            onChange={(checked) => setResults({ autoApprovePlan: checked })}
            title="Start building in Blender right after generating a plan"
          />
          <Button
            size="sm"
            onClick={() => void runPlanStep()}
            busy={status === "running"}
            disabled={!session.scene.prompt.trim() || busy}
          >
            {buildPlan ? "Regenerate" : "Generate plan"}
          </Button>
          <Button
            size="sm"
            variant="primary"
            onClick={() => void approvePlanAndBuild()}
            disabled={!session.scene.prompt.trim() || status === "running" || blendRunning}
          >
            Approve &amp; build <Kbd>{keyLabel(KEYBINDS.confirmStep)}</Kbd>
          </Button>
        </div>
      }
    >
      {status === "outdated" && (
        <p className="text-xs text-warn">
          An earlier step changed since this build plan was written.
        </p>
      )}
      {status === "running" && (
        <p className="text-sm text-muted">Drafting the Blender build plan…</p>
      )}
      <textarea
        rows={12}
        readOnly={status === "running"}
        value={buildPlan}
        onChange={(e) => setBuildPlan(e.target.value)}
        placeholder="Objects, look & render choice, lighting & camera, and reference notes…"
        aria-label="Blender build plan"
        className="soft-inset w-full resize-y border border-line bg-bg/60 px-3 py-2 font-mono text-xs leading-relaxed text-fg placeholder:text-muted/60 focus:border-accent focus:outline-none"
      />
      <p className="text-[11px] text-muted/80">
        Edit any line above before approving. The Blender agent receives this plan along with your
        Scene Spec.
      </p>
    </Card>
  );
}

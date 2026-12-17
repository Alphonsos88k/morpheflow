import { Button, Card, Kbd } from "../../components/ui/index.ts";
import { KEYBINDS, keyLabel } from "../../constants/keybinds.ts";
import { useSessionStore } from "../../stores/sessionStore.ts";
import {
  isBlenderRunning,
  runBuildStep,
  stopBlenderRun,
  undoBlenderRun,
} from "../run/runPipeline.ts";

/** Step 7: the Blender agent's log, viewport preview, build plan reference, and .blend backups. */
export function BuildStep() {
  const { session, goTo } = useSessionStore();
  const { status } = session.steps.build;
  const { buildPlan, buildPlanApproved, buildSteps, buildText, blendVersions, viewportScreenshot } =
    session.results;
  const blendRunning = isBlenderRunning(session.steps);
  const hasBuild = Boolean(buildText || buildSteps.length > 0 || status === "done");

  return (
    <Card
      title="Blender build"
      actions={
        <div className="flex flex-wrap items-center gap-2">
          {blendVersions.length > 0 && (
            <Button size="sm" onClick={() => void undoBlenderRun()} disabled={blendRunning}>
              Undo <Kbd>{keyLabel(KEYBINDS.undoBlend)}</Kbd>
            </Button>
          )}
          {blendRunning ? (
            <Button size="sm" onClick={() => void stopBlenderRun()}>
              Stop <Kbd>{keyLabel(KEYBINDS.stopRun)}</Kbd>
            </Button>
          ) : (
            <Button
              size="sm"
              variant={hasBuild ? "subtle" : "primary"}
              onClick={() => void runBuildStep()}
              disabled={!session.scene.prompt.trim()}
            >
              {hasBuild ? "Build again" : "Build"}
            </Button>
          )}
          {hasBuild && !blendRunning && (
            <Button size="sm" variant="primary" onClick={() => goTo("iterate")}>
              Open Iterate →
            </Button>
          )}
        </div>
      }
    >
      {status === "outdated" && (
        <p className="text-xs text-warn">The prompt or build plan changed since this build.</p>
      )}
      {blendRunning && <p className="text-sm text-muted">The agent is working in Blender…</p>}
      {!hasBuild && !blendRunning && <p className="text-sm text-muted">Nothing built yet.</p>}
      {buildPlan && (
        <details className="border border-line bg-bg/40 px-3 py-2 text-xs text-muted">
          <summary className="cursor-pointer font-medium text-fg/80">
            {buildPlanApproved ? "Approved build plan" : "Build plan (draft)"}
          </summary>
          <pre className="mt-2 font-mono text-[11px] whitespace-pre-wrap">{buildPlan}</pre>
        </details>
      )}
      {viewportScreenshot && (
        <img
          src={viewportScreenshot}
          alt="Blender viewport preview"
          className="w-full border border-line"
        />
      )}
      {buildSteps.length > 0 && (
        <ol className="flex flex-col gap-1 font-mono text-xs text-muted">
          {buildSteps.map((s, i) => (
            // Steps are an append-only log, so the index is a stable key.
            <li key={i} className="truncate">
              <span className="text-accent">{s.tool}</span> {s.summary}
            </li>
          ))}
        </ol>
      )}
      {buildText && <p className="text-sm">{buildText}</p>}
      {blendVersions.length > 0 && (
        <p className="text-xs text-muted/80" title={blendVersions.join("\n")}>
          {blendVersions.length} backup{blendVersions.length > 1 ? "s" : ""} saved before AI runs ·
          latest: <span className="font-mono">{blendVersions.at(-1)?.split("/").at(-1)}</span>
        </p>
      )}
    </Card>
  );
}

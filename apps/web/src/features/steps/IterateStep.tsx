import { useState } from "react";
import { Button, Card, Kbd } from "../../components/ui/index.ts";
import { KEYBINDS, keyLabel } from "../../constants/keybinds.ts";
import { useSessionStore } from "../../stores/sessionStore.ts";
import {
  isBlenderRunning,
  runIterateStep,
  runSuggestionsStep,
  stopBlenderRun,
  undoBlenderRun,
} from "../run/runPipeline.ts";

/** Step 8: incremental edits in Blender, one-click suggestion chips, and .blend undo. */
export function IterateStep() {
  const { session } = useSessionStore();
  const { status } = session.steps.iterate;
  const { iterations, iterateSuggestions, blendVersions, viewportScreenshot } = session.results;
  const [instruction, setInstruction] = useState("");
  const [loadingIdeas, setLoadingIdeas] = useState(false);
  const blendRunning = isBlenderRunning(session.steps);

  const submit = (text = instruction) => {
    const trimmed = text.trim();
    if (!trimmed || blendRunning) return;
    if (text === instruction) setInstruction("");
    void runIterateStep(trimmed);
  };

  const refreshIdeas = async () => {
    setLoadingIdeas(true);
    try {
      await runSuggestionsStep(false);
    } finally {
      setLoadingIdeas(false);
    }
  };

  return (
    <Card
      title="Iterate"
      actions={
        <div className="flex flex-wrap items-center gap-2">
          {blendVersions.length > 0 && (
            <Button size="sm" onClick={() => void undoBlenderRun()} disabled={blendRunning}>
              Undo <Kbd>{keyLabel(KEYBINDS.undoBlend)}</Kbd>
            </Button>
          )}
          {blendRunning && (
            <Button size="sm" onClick={() => void stopBlenderRun()}>
              Stop <Kbd>{keyLabel(KEYBINDS.stopRun)}</Kbd>
            </Button>
          )}
        </div>
      }
    >
      {status === "outdated" && (
        <p className="text-xs text-warn">An earlier step changed since the last edit.</p>
      )}
      {blendRunning && (
        <p className="text-sm text-muted">The agent is applying changes in Blender…</p>
      )}
      {viewportScreenshot && (
        <img
          src={viewportScreenshot}
          alt="Blender viewport preview"
          className="w-full border border-line"
        />
      )}

      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold tracking-widest text-muted uppercase">
            Suggested edits
          </span>
          <Button
            size="sm"
            variant="ghost"
            busy={loadingIdeas}
            onClick={() => void refreshIdeas()}
            disabled={!session.scene.prompt.trim() || blendRunning}
          >
            Refresh ideas
          </Button>
        </div>
        {iterateSuggestions.length > 0 ? (
          <div className="flex flex-wrap gap-2">
            {iterateSuggestions.map((s, i) => (
              <button
                key={`${i}-${s.label}`}
                type="button"
                title={s.edit}
                disabled={blendRunning}
                onClick={() => submit(s.edit)}
                className="border border-line bg-surface-2 px-2.5 py-1 text-xs text-muted transition-[background-color,border-color,color,transform] duration-100 hover:border-accent/60 hover:text-fg active:translate-y-px disabled:opacity-40"
              >
                {s.label}
              </button>
            ))}
          </div>
        ) : (
          <p className="text-xs text-muted/80">
            Click Refresh ideas after a build to get one-click edit suggestions.
          </p>
        )}
      </div>

      <div className="flex flex-col gap-2 border-t border-line pt-3">
        <textarea
          rows={3}
          value={instruction}
          onChange={(e) => setInstruction(e.target.value)}
          onKeyDown={(e) => {
            if (
              e.key === "Enter" &&
              !e.shiftKey &&
              !e.ctrlKey &&
              !e.metaKey &&
              !e.altKey &&
              !e.nativeEvent.isComposing
            ) {
              e.preventDefault();
              submit();
            }
          }}
          placeholder="Describe an incremental change… e.g. make the torches bluer"
          className="soft-inset w-full resize-y border border-line bg-bg/60 px-3 py-2 font-mono text-xs leading-relaxed text-fg placeholder:text-muted/60 focus:border-accent focus:outline-none"
        />
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] text-muted/80">
            Changes only what you ask for; saves a <span className="font-mono">.blend</span> backup
            first.
          </span>
          <Button
            size="sm"
            variant="primary"
            onClick={() => submit()}
            busy={blendRunning}
            disabled={!instruction.trim()}
          >
            Apply edit <Kbd>Enter</Kbd>
          </Button>
        </div>
      </div>

      {iterations.length > 0 && (
        <ol className="flex flex-col gap-2 border-t border-line pt-3">
          {iterations.map((it, i) => (
            <li
              key={`${it.at}-${i}`}
              className="flex flex-col gap-1 border border-line bg-bg/40 p-3"
            >
              <div className="flex items-baseline justify-between gap-2">
                <span className="font-mono text-xs text-accent">
                  #{i + 1} {it.instruction}
                </span>
              </div>
              {it.summary && <p className="text-xs text-fg/90">{it.summary}</p>}
              {it.steps.length > 0 && (
                <details className="text-[11px] text-muted">
                  <summary className="cursor-pointer">
                    {it.steps.length} tool call{it.steps.length > 1 ? "s" : ""}
                  </summary>
                  <ul className="mt-1 flex flex-col gap-0.5 font-mono">
                    {it.steps.map((s, j) => (
                      <li key={j} className="truncate">
                        <span className="text-accent">{s.tool}</span> {s.summary}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </li>
          ))}
        </ol>
      )}
    </Card>
  );
}

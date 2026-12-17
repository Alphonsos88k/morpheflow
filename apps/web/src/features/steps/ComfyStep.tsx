import { Button, Card, Kbd } from "../../components/ui/index.ts";
import { KEYBINDS, keyLabel } from "../../constants/keybinds.ts";
import { useSessionStore } from "../../stores/sessionStore.ts";
import { confirmComfyAndContinue, isRunning, runComfyStep } from "../run/runPipeline.ts";

/** Step 4: concept images from ComfyUI for the current prompt. */
export function ComfyStep() {
  const { session } = useSessionStore();
  const { status } = session.steps.comfy;
  const images = session.results.comfyImages;
  const busy = isRunning(session.steps);
  const hasPrompt = Boolean(session.scene.comfy?.positive.trim() || session.scene.prompt.trim());

  return (
    <Card
      title="ComfyUI images"
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            onClick={() => void runComfyStep()}
            busy={status === "running"}
            disabled={!hasPrompt || busy}
          >
            {images.length ? "Generate again" : "Generate"}
          </Button>
          <Button
            size="sm"
            variant="primary"
            onClick={() => void confirmComfyAndContinue()}
            disabled={!hasPrompt || busy}
          >
            Continue → Plan <Kbd>{keyLabel(KEYBINDS.confirmStep)}</Kbd>
          </Button>
        </div>
      }
    >
      {status === "outdated" && (
        <p className="text-xs text-warn">The prompt changed since these were made.</p>
      )}
      {status === "running" && <p className="text-sm text-muted">Generating…</p>}
      {images.length === 0 && status !== "running" && (
        <p className="text-sm text-muted">
          No images yet. Press Generate, or Continue → Plan to proceed without concept images.
        </p>
      )}
      {images.length > 0 && (
        <div className="grid gap-2 sm:grid-cols-2">
          {images.map((src, i) => (
            <img
              key={`${i}-${src}`}
              src={src}
              alt="Generated concept"
              className="w-full border border-line"
            />
          ))}
        </div>
      )}
    </Card>
  );
}

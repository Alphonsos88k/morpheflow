import { useState } from "react";
import { MODEL_FAMILIES, type LoraSpec, type ModelFamily } from "@morpheflow/spec";
import { Button, Card, Kbd, Select, TextField } from "../../components/ui/index.ts";
import { KEYBINDS, keyLabel } from "../../constants/keybinds.ts";
import { useSessionStore } from "../../stores/sessionStore.ts";
import { confirmEnhanceAndContinue, isRunning, runEnhanceStep } from "../run/runPipeline.ts";
import { CustomModelPicker, useCustomModelState } from "./CustomModelPicker.tsx";
import { LoraEditor } from "./LoraEditor.tsx";
import { PromptAssistPanel } from "./PromptAssistPanel.tsx";

const HEX_COLOR_RE = /^#[0-9a-fA-F]{3,8}$/;

/** Step 3: editable ComfyUI positive/negative prompt, LoRA strengths, and Scene Spec fields. */
export function EnhanceStep() {
  const { session, updateScene, setStepStatus } = useSessionStore();
  const { customMode, activeCustom } = useCustomModelState();
  const { status } = session.steps.enhance;
  const busy = isRunning(session.steps);
  const { scene } = session;
  const comfy = scene.comfy ?? { positive: "", negative: "", loras: [] };

  const propPalette = scene.palette.join(", ");
  const [paletteText, setPaletteText] = useState(propPalette);
  const [syncedPalette, setSyncedPalette] = useState(propPalette);
  if (propPalette !== syncedPalette) {
    setSyncedPalette(propPalette);
    setPaletteText(propPalette);
  }

  const setComfy = (patch: Partial<{ positive: string; negative: string; loras: LoraSpec[] }>) => {
    updateScene({ comfy: { ...comfy, ...patch } }, "enhance");
  };

  const onModelFamilyChange = (modelFamily: ModelFamily) => {
    updateScene({ modelFamily }, "clarify");
    if (comfy.positive && status === "done") setStepStatus("enhance", "outdated");
  };

  const onPaletteChange = (raw: string) => {
    setPaletteText(raw);
    const parsed = raw
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    setSyncedPalette(parsed.join(", "));
    updateScene({ palette: parsed }, "enhance");
  };

  return (
    <Card
      title="Enhanced prompt"
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <Select<ModelFamily>
            ariaLabel="Target image model family"
            value={activeCustom?.modelFamily ?? scene.modelFamily}
            options={MODEL_FAMILIES}
            disabled={customMode}
            title={
              customMode
                ? "Base model family is locked to your selected Stability Matrix model"
                : undefined
            }
            onChange={onModelFamilyChange}
          />
          <Button
            size="sm"
            onClick={() => void runEnhanceStep()}
            busy={status === "running"}
            disabled={!scene.prompt.trim() || busy}
          >
            {comfy.positive ? "Rewrite" : "Generate prompt"}
          </Button>
          <Button
            size="sm"
            variant="primary"
            onClick={() => void confirmEnhanceAndContinue()}
            disabled={!scene.prompt.trim() || busy}
          >
            Confirm → Next <Kbd>{keyLabel(KEYBINDS.confirmStep)}</Kbd>
          </Button>
        </div>
      }
    >
      <CustomModelPicker
        fromStep="clarify"
        onModelChange={() => {
          if (comfy.positive && status === "done") setStepStatus("enhance", "outdated");
        }}
        caption={
          activeCustom
            ? `Stability Matrix active: prompts run on ${activeCustom.displayName} (base family ${activeCustom.modelFamily} locked).`
            : undefined
        }
      />

      {status === "outdated" && (
        <p className="text-xs text-warn">
          Your prompt, Clarify answers, or model changed since this prompt was written.
        </p>
      )}
      {status === "running" && (
        <p className="text-sm text-muted">Writing prompts for {scene.modelFamily}…</p>
      )}

      <label className="flex flex-col gap-1.5 text-sm">
        <span className="text-[13px] font-medium text-muted">Positive prompt</span>
        <textarea
          rows={4}
          value={comfy.positive}
          onChange={(e) => setComfy({ positive: e.target.value })}
          placeholder="Enhanced positive prompt… (generate with AI or write directly)"
          className="soft-inset w-full resize-y border border-line bg-bg/60 px-3 py-2 font-mono text-xs leading-relaxed text-fg placeholder:text-muted/60 focus:border-accent focus:outline-none"
        />
        <span className="text-[11px] text-muted/80">
          Syntax: <span className="font-mono">(term:1.2)</span> weights ·{" "}
          <span className="font-mono">{"{day|night}"}</span> choices ·{" "}
          <span className="font-mono">BREAK</span> auto-splits conditioning chunks
        </span>
      </label>

      <label className="flex flex-col gap-1.5 text-sm">
        <span className="text-[13px] font-medium text-muted">Negative prompt</span>
        <textarea
          rows={2}
          value={comfy.negative}
          onChange={(e) => setComfy({ negative: e.target.value })}
          placeholder="Things to avoid, e.g. (blurry:1.3), low quality"
          className="soft-inset w-full resize-y border border-line bg-bg/60 px-3 py-2 font-mono text-xs leading-relaxed text-fg placeholder:text-muted/60 focus:border-accent focus:outline-none"
        />
      </label>

      {customMode && <PromptAssistPanel modelFile={activeCustom?.fileName} />}

      <LoraEditor loras={comfy.loras} onChange={(loras) => setComfy({ loras })} />

      <div className="grid gap-3 border-t border-line pt-3 sm:grid-cols-2">
        <TextField
          label="Subject"
          value={scene.subject ?? ""}
          onChange={(subject) => updateScene({ subject }, "enhance")}
          placeholder="Main subject"
        />
        <TextField
          label="Style look"
          value={scene.style?.label ?? ""}
          onChange={(label) =>
            updateScene({ style: { label, rules: scene.style?.rules ?? [] } }, "enhance")
          }
          placeholder="e.g. voxel, low poly, smooth"
        />
        <TextField
          label="Environment"
          value={scene.environment ?? ""}
          onChange={(environment) => updateScene({ environment }, "enhance")}
          placeholder="Setting & props"
        />
        <TextField
          label="Lighting"
          value={scene.lighting ?? ""}
          onChange={(lighting) => updateScene({ lighting }, "enhance")}
          placeholder="Warm torches, cool fill…"
        />
        <TextField
          label="Camera"
          value={scene.camera ?? ""}
          onChange={(camera) => updateScene({ camera }, "enhance")}
          placeholder="Isometric 3/4, 50mm…"
        />
        <TextField
          label="Palette (hex)"
          value={paletteText}
          onChange={onPaletteChange}
          placeholder="#e07a1f, #2b2d42"
        />
      </div>

      {scene.palette.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {scene.palette.map((hex, i) => {
            const valid = HEX_COLOR_RE.test(hex);
            return (
              <span
                key={`${i}-${hex}`}
                title={valid ? hex : "Use #RRGGBB hex format"}
                className={`inline-flex items-center gap-1.5 border bg-bg/60 px-2 py-0.5 font-mono text-[11px] ${
                  valid ? "border-line text-muted" : "border-warn/60 text-warn"
                }`}
              >
                <span
                  className="size-2.5 border border-line"
                  style={valid ? { background: hex } : undefined}
                />
                {hex}
              </span>
            );
          })}
        </div>
      )}
    </Card>
  );
}

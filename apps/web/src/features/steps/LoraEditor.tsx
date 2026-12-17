import { useEffect, useState } from "react";
import type { ComfyLorasResponse, LoraSpec } from "@morpheflow/spec";
import { Button, CloseButton, Combobox, Toggle } from "../../components/ui/index.ts";
import { api } from "../../lib/api.ts";

/** Props for the ComfyUI LoRA selector and strength editor. */
export interface LoraEditorProps {
  /** Active LoRAs attached to the Scene Spec. */
  loras: LoraSpec[];
  /** Called whenever a LoRA is added, removed, or has its strength changed. */
  onChange: (loras: LoraSpec[]) => void;
}

/** LoRA picker + per-LoRA strength sliders (0.0–1.0 standard, up to 2.0 in advanced mode). */
export function LoraEditor({ loras, onChange }: LoraEditorProps) {
  const [available, setAvailable] = useState<string[]>([]);
  const [draftName, setDraftName] = useState("");
  const [advanced, setAdvanced] = useState(() => loras.some((l) => l.strength > 1));

  useEffect(() => {
    let active = true;
    void api
      .get<ComfyLorasResponse>("/comfy/loras")
      .then((res) => {
        if (active) setAvailable(res.loras);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  const maxStrength = advanced ? 2 : 1;
  const trimmedDraft = draftName.trim();
  const isDuplicate = trimmedDraft.length > 0 && loras.some((l) => l.name === trimmedDraft);
  const options = available
    .filter((name) => !loras.some((l) => l.name === name))
    .map((name) => ({ value: name }));

  const toggleAdvanced = (next: boolean) => {
    setAdvanced(next);
    if (!next && loras.some((l) => l.strength > 1)) {
      onChange(loras.map((l) => (l.strength > 1 ? { ...l, strength: 1 } : l)));
    }
  };

  const addLora = () => {
    if (!trimmedDraft || isDuplicate) return;
    onChange([...loras, { name: trimmedDraft, strength: 0.7 }]);
    setDraftName("");
  };

  const setStrength = (index: number, strength: number) => {
    onChange(loras.map((item, i) => (i === index ? { ...item, strength } : item)));
  };

  const removeLora = (index: number) => {
    onChange(loras.filter((_, i) => i !== index));
  };

  return (
    <div className="flex flex-col gap-2.5 border-t border-line pt-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[11px] font-semibold tracking-widest text-muted uppercase">
          LoRAs
        </span>
        <Toggle
          label="Advanced (up to 2.0)"
          checked={advanced}
          onChange={toggleAdvanced}
          title="Allow LoRA strengths above 1.0"
        />
      </div>

      <div className="flex items-end gap-2">
        <div className="min-w-0 flex-1">
          <Combobox
            ariaLabel="LoRA filename"
            value={draftName}
            onChange={setDraftName}
            options={options}
            placeholder={
              available.length ? "Pick installed LoRA or type filename…" : "Enter LoRA filename…"
            }
          />
        </div>
        <Button size="sm" onClick={addLora} disabled={!trimmedDraft || isDuplicate}>
          Add LoRA
        </Button>
      </div>

      {loras.length > 0 && (
        <ul className="flex flex-col gap-2">
          {loras.map((lora, i) => (
            <li
              key={`${i}-${lora.name}`}
              className="flex items-center gap-3 border border-line bg-bg/50 px-3 py-1.5 text-xs"
            >
              <span className="min-w-0 flex-1 truncate font-mono text-fg" title={lora.name}>
                {lora.name}
              </span>
              <input
                type="range"
                min={0}
                max={maxStrength}
                step={0.05}
                value={Math.min(lora.strength, maxStrength)}
                aria-label={`${lora.name} strength`}
                onChange={(e) => setStrength(i, Number(e.target.value))}
                className="w-28 accent-accent"
              />
              <span className="w-10 text-right font-mono text-muted">
                {lora.strength.toFixed(2)}
              </span>
              <CloseButton label={`Remove ${lora.name}`} onClick={() => removeLora(i)} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

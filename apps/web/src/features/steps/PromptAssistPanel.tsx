import { useEffect, useState } from "react";
import type {
  CivitaiAssistResponse,
  PromptAssistOutput,
  PromptAssistResponse,
  RecommendedComfySettings,
} from "@morpheflow/spec";
import { Button, Toggle } from "../../components/ui/index.ts";
import { toast } from "../../components/ui/toastStore.ts";
import { api, messageOf } from "../../lib/api.ts";
import { useSessionStore } from "../../stores/sessionStore.ts";
import { useSettingsStore } from "../../stores/settingsStore.ts";
import { isRunning } from "../run/runPipeline.ts";
import { SfwExampleGrid } from "./SfwExampleGrid.tsx";

/** Props for the Civitai SFW Prompt Assist panel. */
export interface PromptAssistPanelProps {
  /** Currently selected custom checkpoint filename, or undefined. */
  modelFile?: string;
}

interface AssistFetchState {
  key: string;
  data: CivitaiAssistResponse | null;
  error: string | null;
}

function RecommendedChips({ rec }: { rec: RecommendedComfySettings }) {
  if (!rec.sampler && !rec.steps && !rec.cfgScale && !rec.resolution) return null;
  return (
    <div className="flex flex-wrap gap-2 font-mono text-[11px]">
      {rec.sampler && (
        <span className="border border-line bg-surface px-2 py-0.5 text-fg">
          Sampler: {rec.sampler}
        </span>
      )}
      {rec.steps && (
        <span className="border border-line bg-surface px-2 py-0.5 text-fg">
          Steps: {rec.steps}
        </span>
      )}
      {rec.cfgScale && (
        <span className="border border-line bg-surface px-2 py-0.5 text-fg">
          CFG: {rec.cfgScale}
        </span>
      )}
      {rec.resolution && (
        <span className="border border-line bg-surface px-2 py-0.5 text-fg">
          Size: {rec.resolution}
        </span>
      )}
    </div>
  );
}

function TriggerWordBar({ words, onPick }: { words: string[]; onPick: (w: string) => void }) {
  if (words.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className="text-[11px] text-muted">Triggers:</span>
      {words.map((word, i) => (
        <button
          key={`${i}-${word}`}
          type="button"
          onClick={() => onPick(word)}
          title="Click to prepend trigger word"
          className="shrink-0 whitespace-nowrap border border-accent/40 bg-accent/10 px-2 py-0.5 font-mono text-[11px] text-accent transition-colors hover:border-accent hover:bg-accent/15 active:translate-y-px"
        >
          + {word}
        </button>
      ))}
    </div>
  );
}

function AiRecommendationBanner({ rec }: { rec: PromptAssistOutput["recommended"] }) {
  const summary = [
    rec.sampler ? `Sampler: ${rec.sampler}` : null,
    rec.steps ? `Steps: ${rec.steps}` : null,
    rec.cfgScale ? `CFG: ${rec.cfgScale}` : null,
  ]
    .filter(Boolean)
    .join(" · ");
  if (!summary && rec.notes.length === 0) return null;
  return (
    <div className="flex flex-col gap-1 border border-accent/40 bg-accent/5 p-2.5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-mono text-[11px] font-medium text-accent">AI Recommended</span>
        {summary && <span className="font-mono text-[11px] text-fg">{summary}</span>}
      </div>
      {rec.notes.map((note, i) => (
        <p key={i} className="leading-snug text-muted">
          • {note}
        </p>
      ))}
    </div>
  );
}

const assistBadge = (assist: CivitaiAssistResponse): string => {
  if (assist.source === "civitai_api") {
    const shown = Math.min(assist.examples.length, 4);
    return assist.examples.length > shown
      ? `Showing ${shown} of ${assist.examples.length} SFW Civitai examples`
      : `${assist.examples.length} SFW Civitai examples`;
  }
  return assist.source === "local_sidecar" ? "Loaded from local sidecar" : "No Civitai metadata";
};

/**
 * Toggleable Civitai SFW Prompt Assist panel: shows model usage notes, recommended sampler/CFG/steps,
 * clickable trigger words, SFW reference images with generation metadata, and AI prompt tuning.
 * @param props - Active Stability Matrix model filename.
 * @returns Collapsible Civitai SFW assist panel.
 */
export function PromptAssistPanel({ modelFile }: PromptAssistPanelProps) {
  const defaultOn = useSettingsStore((s) => s.settings?.comfy.promptAssistEnabled ?? false);
  const { session, updateScene } = useSessionStore();
  const [userOpen, setUserOpen] = useState<boolean | null>(null);
  const [assistState, setAssistState] = useState<AssistFetchState | null>(null);
  const [aiRec, setAiRec] = useState<{
    key: string;
    rec: PromptAssistOutput["recommended"];
  } | null>(null);
  const [tuning, setTuning] = useState(false);

  const open = userOpen ?? defaultOn;
  const matched = assistState && assistState.key === modelFile ? assistState : null;
  const loading = open && Boolean(modelFile) && !matched;
  const assist = matched?.data ?? null;
  const loadError = matched?.error ?? null;

  useEffect(() => {
    if (!open || !modelFile) return;
    const controller = new AbortController();
    void api
      .get<CivitaiAssistResponse>(
        `/comfy/civitai-assist?model=${encodeURIComponent(modelFile)}`,
        controller.signal,
      )
      .then((res) => setAssistState({ key: modelFile, data: res, error: null }))
      .catch((err) => {
        if (!controller.signal.aborted) {
          setAssistState({ key: modelFile, data: null, error: messageOf(err) });
        }
      });
    return () => controller.abort();
  }, [open, modelFile]);

  const comfy = session.scene.comfy ?? { positive: "", negative: "", loras: [] };

  const applyPrompts = (positive: string, negative: string, mode: "replace" | "append") => {
    const nextPos =
      mode === "append" && comfy.positive.trim()
        ? `${comfy.positive.trim()}, ${positive}`
        : positive;
    const nextNeg =
      mode === "replace"
        ? negative
        : negative.trim()
          ? comfy.negative.trim()
            ? `${comfy.negative.trim()}, ${negative}`
            : negative
          : comfy.negative;
    updateScene({ comfy: { ...comfy, positive: nextPos, negative: nextNeg } }, "enhance");
    toast({
      kind: "info",
      message: mode === "append" ? "Appended example tags." : "Applied prompt from SFW example.",
    });
  };

  const insertTrigger = (word: string) => {
    const tokens = new Set(comfy.positive.split(/[,;\n]+/).map((t) => t.trim().toLowerCase()));
    if (tokens.has(word.trim().toLowerCase())) {
      toast({ kind: "info", message: `Trigger "${word}" is already in the prompt.` });
      return;
    }
    const nextPos = comfy.positive.trim() ? `${word}, ${comfy.positive.trim()}` : word;
    updateScene({ comfy: { ...comfy, positive: nextPos } }, "enhance");
  };

  const tuneWithAi = async () => {
    if (!modelFile || !session.scene.prompt.trim()) return;
    const sessionId = session.id;
    const targetFile = modelFile;
    setTuning(true);
    try {
      const res = await api.post<PromptAssistResponse>("/workflow/prompt-assist", {
        prompt: session.scene.prompt,
        customCheckpoint: targetFile,
        modelFamily: session.scene.modelFamily,
        currentPositive: comfy.positive,
        currentNegative: comfy.negative,
      });
      const freshStore = useSessionStore.getState();
      if (freshStore.session.id !== sessionId) return;
      const freshComfy = freshStore.session.scene.comfy ?? {
        positive: "",
        negative: "",
        loras: [],
      };
      freshStore.updateScene(
        { comfy: { ...freshComfy, positive: res.data.positive, negative: res.data.negative } },
        "enhance",
      );
      freshStore.addUsage(res.usage);
      setAiRec({ key: targetFile, rec: res.data.recommended });
      toast({ kind: "info", message: "Tuned prompt using model metadata & SFW examples." });
    } catch (err) {
      toast({ kind: "error", message: messageOf(err) });
    } finally {
      setTuning(false);
    }
  };

  const busy = tuning || isRunning(session.steps);

  return (
    <div className="flex flex-col gap-3 border-t border-line pt-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-3">
          <Toggle
            label="Prompt Assist (Civitai SFW)"
            checked={open}
            onChange={setUserOpen}
            title="Fetch SFW Civitai examples & generation metadata for the selected model"
          />
          {open && !loading && assist && (
            <span className="font-mono text-[11px] text-muted">{assistBadge(assist)}</span>
          )}
        </div>
        {open && modelFile && (
          <Button
            size="sm"
            variant="subtle"
            busy={tuning}
            disabled={!session.scene.prompt.trim() || busy}
            onClick={() => void tuneWithAi()}
          >
            AI Tune for Model
          </Button>
        )}
      </div>

      {open && !modelFile && (
        <p className="text-xs text-muted">
          Select a custom Stability Matrix model above to view SFW examples and recommended
          settings.
        </p>
      )}
      {open && modelFile && loading && (
        <p className="text-xs text-muted">Fetching SFW examples and metadata…</p>
      )}
      {open && modelFile && !loading && loadError && (
        <p className="text-xs text-bad">Couldn&apos;t load Civitai SFW assist: {loadError}</p>
      )}
      {open && modelFile && !loading && assist && (
        <div className="flex flex-col gap-3 border border-line bg-bg/40 p-3">
          {aiRec?.key === modelFile && <AiRecommendationBanner rec={aiRec.rec} />}
          <RecommendedChips rec={assist.recommendedSettings} />
          <TriggerWordBar words={assist.model?.trainedWords ?? []} onPick={insertTrigger} />
          {assist.recommendedSettings.tips.length > 0 && (
            <ul className="flex flex-col gap-1 text-xs text-muted">
              {assist.recommendedSettings.tips.map((tip, i) => (
                <li key={i} className="leading-snug">
                  • {tip}
                </li>
              ))}
            </ul>
          )}
          <SfwExampleGrid examples={assist.examples} onApply={applyPrompts} />
        </div>
      )}
    </div>
  );
}

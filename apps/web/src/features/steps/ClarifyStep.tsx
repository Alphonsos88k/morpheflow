import { useEffect, useRef, useState } from "react";
import { MODEL_FAMILIES, type ModelFamily } from "@morpheflow/spec";
import { Button, Card, Kbd, Select } from "../../components/ui/index.ts";
import { toast } from "../../components/ui/toastStore.ts";
import { KEYBINDS, keyLabel } from "../../constants/keybinds.ts";
import { isTypingTarget } from "../../hooks/useKeybind.ts";
import { useSessionStore } from "../../stores/sessionStore.ts";
import { useUiStore } from "../../stores/uiStore.ts";
import { confirmClarifyAndContinue, isRunning, runClarifyStep } from "../run/runPipeline.ts";
import { CustomModelPicker, useCustomModelState } from "./CustomModelPicker.tsx";

interface QuestionCardProps {
  index: number;
  question: string;
  options: string[];
  answer: string;
  active: boolean;
  cardRef: (el: HTMLDivElement | null) => void;
  onActivate: () => void;
  onAnswer: (value: string) => void;
}

/** One Clarify question with 1–4 quick-pick buttons and a custom text input. */
function QuestionCard({
  index,
  question,
  options,
  answer,
  active,
  cardRef,
  onActivate,
  onAnswer,
}: QuestionCardProps) {
  return (
    <div
      ref={cardRef}
      tabIndex={-1}
      onFocusCapture={onActivate}
      onClick={onActivate}
      className={`flex flex-col gap-2.5 border p-3 transition-colors outline-none ${
        active ? "border-accent/60 bg-surface-2/40" : "border-line bg-bg/40"
      }`}
    >
      <div className="text-sm font-medium text-fg">
        <span className="mr-2 font-mono text-xs text-accent">{index + 1}.</span>
        {question}
      </div>
      <div className="grid gap-1.5 sm:grid-cols-2">
        {options.map((option, optIndex) => {
          const picked = answer === option;
          return (
            <button
              key={`${optIndex}-${option}`}
              type="button"
              onClick={() => onAnswer(option)}
              className={`flex items-center justify-between gap-2 border px-3 py-2 text-left text-xs transition-[background-color,border-color,color,transform] duration-100 active:translate-y-px ${
                picked
                  ? "border-accent bg-accent/15 text-fg"
                  : "border-line bg-surface text-muted hover:border-muted hover:text-fg"
              }`}
            >
              <span>{option}</span>
              <Kbd>{optIndex + 1}</Kbd>
            </button>
          );
        })}
      </div>
      <input
        value={answer}
        onChange={(e) => onAnswer(e.target.value)}
        placeholder="Or type your own answer…"
        aria-label={`Custom answer for question ${index + 1}`}
        className="border border-line bg-surface px-2.5 py-1.5 text-xs text-fg placeholder:text-muted/60 focus:border-accent focus:outline-none"
      />
    </div>
  );
}

/** Step 2: 3–5 plain-language Q&As + creative twist chips before generating prompts. */
export function ClarifyStep() {
  const { session, updateScene, setClarifyAnswer } = useSessionStore();
  const { customMode, activeCustom } = useCustomModelState();
  const modalOpen = useUiStore((s) => s.paletteOpen || s.settingsOpen);
  const { status } = session.steps.clarify;
  const busy = isRunning(session.steps);
  const {
    clarifyQuestions: questions,
    clarifySuggestions: suggestions,
    clarifyAnswers,
  } = session.results;
  const [activeIndex, setActiveIndex] = useState(0);
  const cardRefs = useRef<(HTMLDivElement | null)[]>([]);
  const safeIndex = Math.min(activeIndex, Math.max(questions.length - 1, 0));

  useEffect(() => {
    if (questions.length === 0 || modalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || isTypingTarget(e.target)) return;
      const digit = Number(e.key);
      const activeQ = questions[safeIndex];
      if (digit < 1 || digit > 4 || !activeQ) return;
      const option = activeQ.options[digit - 1];
      if (!option) return;
      e.preventDefault();
      setClarifyAnswer(safeIndex, option);
      const next = Math.min(safeIndex + 1, questions.length - 1);
      setActiveIndex(next);
      cardRefs.current[next]?.focus();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [questions, safeIndex, modalOpen, setClarifyAnswer]);

  const applyTwist = (label: string, change: string) => {
    const base = session.scene.prompt.trim();
    if (base.toLowerCase().includes(change.toLowerCase())) {
      toast({ kind: "info", message: `Twist "${label}" is already in your prompt.` });
      return;
    }
    updateScene({ prompt: base ? `${base}, ${change}` : change }, "clarify");
    toast({ kind: "info", message: `Applied twist "${label}" to your prompt.` });
  };

  return (
    <Card
      title="Clarify"
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <Select<ModelFamily>
            ariaLabel="Target image model family"
            value={activeCustom?.modelFamily ?? session.scene.modelFamily}
            options={MODEL_FAMILIES}
            disabled={customMode}
            title={
              customMode
                ? "Base model family is locked to your selected Stability Matrix model"
                : undefined
            }
            onChange={(modelFamily) => updateScene({ modelFamily }, "prompt")}
          />
          <Button
            size="sm"
            onClick={() => void runClarifyStep()}
            busy={status === "running"}
            disabled={!session.scene.prompt.trim() || busy}
          >
            {questions.length ? "Ask again" : "Ask questions"}
          </Button>
          <Button
            size="sm"
            variant="primary"
            onClick={() => void confirmClarifyAndContinue()}
            disabled={!session.scene.prompt.trim() || busy}
          >
            Confirm <Kbd>{keyLabel(KEYBINDS.confirmStep)}</Kbd>
          </Button>
        </div>
      }
    >
      <CustomModelPicker fromStep="clarify" />
      {status === "outdated" && (
        <p className="text-xs text-warn">The prompt changed since these questions were asked.</p>
      )}
      {status === "running" && (
        <p className="text-sm text-muted">Thinking of a few quick questions…</p>
      )}
      {questions.length === 0 && status !== "running" && (
        <p className="text-sm text-muted">
          No questions yet. Press Ask questions, or Confirm to jump straight ahead.
        </p>
      )}
      {questions.length > 0 && (
        <div className="flex flex-col gap-3">
          {questions.map((q, i) => (
            <QuestionCard
              key={`${i}-${q.question}`}
              index={i}
              question={q.question}
              options={q.options}
              answer={clarifyAnswers[String(i)] ?? ""}
              active={safeIndex === i}
              cardRef={(el) => {
                cardRefs.current[i] = el;
              }}
              onActivate={() => setActiveIndex(i)}
              onAnswer={(val) => setClarifyAnswer(i, val)}
            />
          ))}
          <p className="text-[11px] text-muted/80">
            Keys: <span className="font-mono">1–4</span> picks an option ·{" "}
            <span className="font-mono">Tab</span> moves between questions ·{" "}
            <span className="font-mono">{keyLabel(KEYBINDS.confirmStep)}</span> confirms.
          </p>
        </div>
      )}
      {suggestions.length > 0 && (
        <div className="flex flex-col gap-2 border-t border-line pt-3">
          <span className="text-[11px] font-semibold tracking-widest text-muted uppercase">
            Creative twists
          </span>
          <div className="flex flex-wrap gap-2">
            {suggestions.map((s, i) => {
              const applied = session.scene.prompt.toLowerCase().includes(s.change.toLowerCase());
              return (
                <button
                  key={`${i}-${s.label}`}
                  type="button"
                  title={s.change}
                  onClick={() => applyTwist(s.label, s.change)}
                  className={`border px-2.5 py-1 text-xs transition-[background-color,border-color,color,transform] duration-100 active:translate-y-px ${
                    applied
                      ? "border-accent/60 bg-accent/10 text-fg"
                      : "border-line bg-surface-2 text-muted hover:border-accent/60 hover:text-fg"
                  }`}
                >
                  {applied ? "✓ " : "+ "}
                  {s.label}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </Card>
  );
}

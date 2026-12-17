import { useState } from "react";
import type { CivitaiSfwExample } from "@morpheflow/spec";
import { Button } from "../../components/ui/index.ts";

/** Props for rendering SFW Civitai example cards with prompt apply actions. */
export interface SfwExampleGridProps {
  /** Strictly SFW Civitai reference examples. */
  examples: CivitaiSfwExample[];
  /** Applies positive and negative prompts from an example (`append` or `replace`). */
  onApply: (positive: string, negative: string, mode: "append" | "replace") => void;
}

function ExampleThumb({ url }: { url: string }) {
  const [broken, setBroken] = useState(false);
  if (broken) {
    return (
      <div className="grid h-24 w-20 shrink-0 place-items-center border border-line bg-bg font-mono text-[10px] text-muted">
        SFW
      </div>
    );
  }
  return (
    <img
      src={url}
      alt="SFW model reference"
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => setBroken(true)}
      className="h-24 w-20 shrink-0 border border-line object-cover"
    />
  );
}

function SfwExampleCard({
  example,
  onApply,
}: {
  example: CivitaiSfwExample;
  onApply: SfwExampleGridProps["onApply"];
}) {
  const metaLabel =
    [
      example.sampler,
      example.steps ? `${example.steps} steps` : null,
      example.cfgScale ? `CFG ${example.cfgScale}` : null,
    ]
      .filter(Boolean)
      .join(" · ") || "SFW reference";

  return (
    <div className="flex flex-col justify-between gap-2 border border-line bg-surface p-2.5">
      <div className="flex gap-2.5">
        <ExampleThumb url={example.imageUrl} />
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="font-mono text-[10px] text-accent">{metaLabel}</span>
          <p
            title={example.prompt}
            className="line-clamp-4 font-mono text-[11px] leading-snug text-fg/90"
          >
            {example.prompt}
          </p>
          {example.negativePrompt && (
            <p
              title={example.negativePrompt}
              className="line-clamp-1 font-mono text-[10px] text-muted"
            >
              Neg: {example.negativePrompt}
            </p>
          )}
        </div>
      </div>
      <div className="flex gap-2 border-t border-line pt-2">
        <Button size="sm" onClick={() => onApply(example.prompt, example.negativePrompt, "append")}>
          + Append tags
        </Button>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => onApply(example.prompt, example.negativePrompt, "replace")}
        >
          Use exact
        </Button>
      </div>
    </div>
  );
}

/**
 * Displays up to four SFW Civitai example cards with metadata and append/replace actions.
 * @param props - SFW examples array and apply handler.
 * @returns Responsive two-column example grid or empty-state note.
 */
export function SfwExampleGrid({ examples, onApply }: SfwExampleGridProps) {
  if (examples.length === 0) {
    return (
      <p className="text-xs text-muted">
        No SFW example images with prompt metadata found for this model yet.
      </p>
    );
  }
  return (
    <div className="grid gap-2.5 sm:grid-cols-2">
      {examples.slice(0, 4).map((ex) => (
        <SfwExampleCard key={ex.id} example={ex} onApply={onApply} />
      ))}
    </div>
  );
}

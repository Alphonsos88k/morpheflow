import type { CustomModelInfo } from "@morpheflow/spec";
import { ModelThumb } from "./ModelThumb.tsx";

/** Props for one model option card inside `ModelCardSelect`. */
export interface ModelCardOptionProps {
  /** Unique DOM id for `aria-activedescendant`. */
  id: string;
  /** Model metadata to render. */
  model: CustomModelInfo;
  /** Whether this model is currently selected. */
  selected: boolean;
  /** Whether keyboard/hover focus currently highlights this option. */
  highlighted: boolean;
  /** Called on pointer hover. */
  onHover: () => void;
  /** Called on click selection. */
  onSelect: () => void;
}

/**
 * One option card row in the custom-model dropdown showing thumbnail, base badge, filename, triggers, and tags.
 * @param props - Option id, metadata, active/selected states, and handlers.
 * @returns Listbox option element.
 */
export function ModelCardOption({
  id,
  model,
  selected,
  highlighted,
  onHover,
  onSelect,
}: ModelCardOptionProps) {
  return (
    <li
      id={id}
      role="option"
      aria-selected={selected}
      onMouseEnter={onHover}
      onMouseDown={(e) => {
        e.preventDefault();
        onSelect();
      }}
      className={`relative flex cursor-pointer items-center gap-3.5 px-3.5 py-2.5 transition-colors ${
        highlighted ? "bg-surface-2" : "bg-surface"
      }`}
    >
      {selected && (
        <span className="absolute inset-y-0 left-0 w-0.5 bg-accent shadow-[0_0_8px] shadow-accent/70" />
      )}
      <ModelThumb model={model} sizeClass="h-16 w-12" />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="truncate text-sm font-medium text-fg">{model.displayName}</span>
          {model.versionName && (
            <span className="border border-line bg-bg px-1.5 py-0.5 font-mono text-[10px] text-muted">
              {model.versionName}
            </span>
          )}
          <span className="border border-accent/40 bg-accent/10 px-1.5 py-0.5 font-mono text-[10px] text-accent">
            {model.baseModelRaw ?? model.modelFamily}
          </span>
        </div>
        <span className="truncate font-mono text-[11px] text-muted">{model.fileName}</span>
        {(model.trainedWords.length > 0 || model.tags.length > 0) && (
          <div className="flex flex-wrap gap-1 pt-0.5">
            {model.trainedWords.slice(0, 3).map((tw, idx) => (
              <span
                key={`tw-${idx}`}
                className="border border-accent/40 bg-accent/10 px-1.5 py-0.5 font-mono text-[10px] text-accent"
              >
                {tw}
              </span>
            ))}
            {model.tags.slice(0, 4).map((tag, idx) => (
              <span
                key={`tag-${idx}`}
                className="border border-line bg-bg px-1.5 py-0.5 text-[10px] text-muted"
              >
                {tag}
              </span>
            ))}
          </div>
        )}
      </div>
    </li>
  );
}

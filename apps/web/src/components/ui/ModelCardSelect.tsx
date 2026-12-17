import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type FocusEvent,
  type KeyboardEvent,
} from "react";
import type { CustomModelInfo } from "@morpheflow/spec";
import { ModelCardOption } from "./ModelCardOption.tsx";
import { ModelThumb } from "./ModelThumb.tsx";

/** Props for the expansive custom-model dropdown with preview images. */
export interface ModelCardSelectProps {
  /** Currently selected `CustomModelInfo.fileName`, or empty string. */
  value: string;
  /** Discovered custom checkpoints or diffusion models. */
  models: CustomModelInfo[];
  /** Called with the chosen model record. */
  onChange: (model: CustomModelInfo) => void;
  /** Accessible label for screen readers. */
  ariaLabel?: string;
}

const matchesQuery = (model: CustomModelInfo, tokens: string[]): boolean => {
  if (tokens.length === 0) return true;
  const hay =
    `${model.displayName} ${model.versionName ?? ""} ${model.fileName} ${model.modelFamily} ${model.baseModelRaw ?? ""} ${model.tags.join(" ")} ${model.trainedWords.join(" ")}`.toLowerCase();
  return tokens.every((t) => hay.includes(t));
};

function ModelTrigger({
  triggerRef,
  ariaLabel,
  listId,
  open,
  selected,
  modelCount,
  onClick,
}: {
  triggerRef: React.RefObject<HTMLButtonElement | null>;
  ariaLabel: string;
  listId: string;
  open: boolean;
  selected: CustomModelInfo | null;
  modelCount: number;
  onClick: () => void;
}) {
  const accessibleName = selected ? `${ariaLabel}: ${selected.displayName}` : ariaLabel;
  return (
    <button
      ref={triggerRef}
      type="button"
      aria-label={accessibleName}
      aria-haspopup="listbox"
      aria-expanded={open}
      aria-controls={open ? listId : undefined}
      onClick={onClick}
      className="flex w-full items-center gap-3 border border-line bg-surface px-3 py-2 text-left transition-[border-color,background-color,transform] duration-100 hover:border-muted hover:bg-surface-2 active:translate-y-px"
    >
      <ModelThumb model={selected} sizeClass="size-10" />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="flex items-center gap-2">
          <span className="truncate text-sm font-medium text-fg">
            {selected ? selected.displayName : "Choose a Stability Matrix model…"}
          </span>
          {selected?.versionName && (
            <span className="border border-line bg-bg px-1.5 py-0.5 font-mono text-[10px] text-muted">
              {selected.versionName}
            </span>
          )}
        </span>
        <span className="truncate font-mono text-[11px] text-muted">
          {selected
            ? selected.fileName
            : `${modelCount} custom ${modelCount === 1 ? "model" : "models"} detected`}
        </span>
      </span>
      {selected && (
        <span className="shrink-0 border border-accent/50 bg-accent/10 px-2 py-0.5 font-mono text-[10px] text-accent">
          {selected.baseModelRaw ?? selected.modelFamily}
        </span>
      )}
      <span className="shrink-0 text-xs text-muted">{open ? "▴" : "▾"}</span>
    </button>
  );
}

/**
 * Expansive modern dropdown for picking custom/distilled Stability Matrix models,
 * showing model preview artwork, base model badge, tags, and trigger words.
 * @param props - Model list, active selection, and change handler.
 * @returns Accessible searchable dropdown selector.
 */
export function ModelCardSelect({
  value,
  models,
  onChange,
  ariaLabel = "Select custom model",
}: ModelCardSelectProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const listId = useId();
  const wrapperRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  const selected = useMemo(() => models.find((m) => m.fileName === value) ?? null, [models, value]);
  const matches = useMemo(() => {
    const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return models.filter((m) => matchesQuery(m, tokens));
  }, [models, query]);

  const safeActive = Math.min(active, Math.max(0, matches.length - 1));
  const activeOption = matches[safeActive];
  const closeMenu = (restoreFocus = false) => {
    setOpen(false);
    setQuery("");
    setActive(0);
    if (restoreFocus) queueMicrotask(() => triggerRef.current?.focus());
  };

  useEffect(() => {
    if (!open) return;
    searchRef.current?.focus();
    const onPointerDown = (e: PointerEvent) => {
      if (e.target instanceof Node && !wrapperRef.current?.contains(e.target)) closeMenu();
    };
    window.addEventListener("pointerdown", onPointerDown);
    return () => window.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const item = listRef.current?.children.item(safeActive);
    if (item instanceof HTMLElement) item.scrollIntoView({ block: "nearest" });
  }, [open, safeActive]);

  const pick = (model: CustomModelInfo) => {
    onChange(model);
    closeMenu(true);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!open) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        setOpen(true);
      }
      return;
    }
    if (e.key === "ArrowDown") {
      setActive((i) =>
        Math.min((i >= matches.length ? safeActive : i) + 1, Math.max(0, matches.length - 1)),
      );
    } else if (e.key === "ArrowUp") {
      setActive((i) => Math.max((i >= matches.length ? safeActive : i) - 1, 0));
    } else if (e.key === "Enter" && activeOption) {
      pick(activeOption);
    } else if (e.key === "Escape") {
      closeMenu(true);
    } else {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
  };

  const onBlur = (e: FocusEvent<HTMLDivElement>) => {
    if (e.relatedTarget instanceof Node && wrapperRef.current?.contains(e.relatedTarget)) return;
    if (e.relatedTarget !== null) closeMenu();
  };

  return (
    <div ref={wrapperRef} onKeyDown={onKeyDown} onBlur={onBlur} className="relative">
      <ModelTrigger
        triggerRef={triggerRef}
        ariaLabel={ariaLabel}
        listId={listId}
        open={open}
        selected={selected}
        modelCount={models.length}
        onClick={() => (open ? closeMenu() : setOpen(true))}
      />
      {open && (
        <div className="absolute right-0 left-0 z-50 mt-1 flex flex-col border border-line bg-surface shadow-[0_24px_48px_-12px_rgb(0_0_0/0.8)]">
          <div className="border-b border-line p-2">
            <input
              ref={searchRef}
              role="combobox"
              aria-label="Search custom models"
              aria-expanded={open}
              aria-controls={listId}
              aria-activedescendant={activeOption ? `${listId}-${safeActive}` : undefined}
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setActive(0);
              }}
              placeholder="Search custom models, family, tags, or triggers…"
              className="w-full border border-line bg-bg px-2.5 py-1.5 font-mono text-xs text-fg placeholder:text-muted/60 focus:border-accent focus:outline-none"
            />
          </div>
          <ul
            ref={listRef}
            id={listId}
            role="listbox"
            className="flex max-h-96 flex-col divide-y divide-line overflow-y-auto"
          >
            {matches.map((model, i) => (
              <ModelCardOption
                key={model.filePath}
                id={`${listId}-${i}`}
                model={model}
                selected={model.fileName === value}
                highlighted={i === safeActive}
                onHover={() => setActive(i)}
                onSelect={() => pick(model)}
              />
            ))}
            {matches.length === 0 && (
              <li role="presentation" className="px-4 py-3 text-xs text-muted">
                No matching custom models.
              </li>
            )}
          </ul>
        </div>
      )}
    </div>
  );
}

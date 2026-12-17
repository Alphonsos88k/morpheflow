import { Kbd } from "./Kbd.tsx";

export interface ToggleProps {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  /** Keyboard shortcut shown inside the switch, e.g. "Alt+C". */
  shortcut?: string;
  disabled?: boolean;
  /** Tooltip, e.g. why it's disabled. */
  title?: string;
  /** Classic ~4px soft-bevel switch for the prompt box row. Default: square. */
  soft?: boolean;
}

/** On/off switch used for step and feature toggles. */
export function Toggle({ label, checked, onChange, shortcut, disabled, title, soft }: ToggleProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      title={title}
      onClick={() => onChange(!checked)}
      className={`inline-flex shrink-0 items-center gap-2 border text-xs whitespace-nowrap transition-[background-color,border-color,color,transform,box-shadow] duration-100 disabled:cursor-not-allowed disabled:opacity-40 ${
        soft ? "soft-bevel px-3.5 py-1.5" : "px-3 py-1 active:translate-y-px"
      } ${checked ? "border-accent/60 bg-accent/10 text-fg" : "border-line text-muted hover:text-fg"}`}
    >
      <span className={`size-1.5 rounded-full ${checked ? "bg-accent" : "bg-line"}`} />
      {label}
      {shortcut && <Kbd>{shortcut}</Kbd>}
    </button>
  );
}

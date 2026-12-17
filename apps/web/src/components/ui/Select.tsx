/** Props for a labeled native select dropdown. */
export interface SelectProps<T extends string> {
  /** Visible label above the field; omit inside toolbars (then `ariaLabel` names it). */
  label?: string;
  /** Accessible name when `label` is omitted. */
  ariaLabel?: string;
  /** Currently selected option value. */
  value: T;
  /** Allowed string option values. */
  options: readonly T[];
  /** Called with the newly selected value. */
  onChange: (value: T) => void;
  /** Display text per option; defaults to the value itself. */
  labels?: Partial<Record<T, string>>;
  /** Disables changing the selection (e.g. locked to a custom Stability Matrix model). */
  disabled?: boolean;
  /** Tooltip explaining the control or why it's disabled. */
  title?: string;
}

/**
 * Labeled dropdown for a fixed list of string options.
 * @param props - Select label, value, option list, and change handler.
 * @returns Styled native select element.
 */
export function Select<T extends string>({
  label,
  ariaLabel,
  value,
  options,
  onChange,
  labels,
  disabled,
  title,
}: SelectProps<T>) {
  return (
    <label className="flex flex-col gap-1.5 text-sm">
      {label && <span className="text-[13px] font-medium text-muted">{label}</span>}
      <select
        aria-label={ariaLabel ?? label}
        value={value}
        disabled={disabled}
        title={title}
        onChange={(e) => onChange(e.target.value as T)}
        className="border border-line bg-surface px-2 py-1.5 text-[13px] text-fg transition-colors hover:border-muted focus:border-accent disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:border-line"
      >
        {options.map((o) => (
          <option key={o} value={o} className="bg-surface text-fg">
            {labels?.[o] ?? o}
          </option>
        ))}
      </select>
    </label>
  );
}

import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Kbd, Modal } from "../../components/ui/index.ts";
import { KEYBINDS, keyLabel } from "../../constants/keybinds.ts";
import { useKeybind } from "../../hooks/useKeybind.ts";
import { useUiStore } from "../../stores/uiStore.ts";
import type { Command } from "./useCommands.ts";

export interface CommandPaletteProps {
  commands: Command[];
}

function PaletteBody({ commands, onClose }: { commands: Command[]; onClose: () => void }) {
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLUListElement>(null);

  const matches = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    return commands.filter(
      (c) =>
        c.id !== "palette" &&
        (c.when?.() ?? true) &&
        words.every((w) => `${c.group} ${c.title}`.toLowerCase().includes(w)),
    );
  }, [commands, query]);

  const safeActive = Math.min(active, Math.max(0, matches.length - 1));

  useEffect(() => {
    listRef.current?.children[safeActive]?.scrollIntoView({ block: "nearest" });
  }, [safeActive]);

  const run = (command: Command | undefined) => {
    if (!command) return;
    onClose();
    command.run();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      setActive((i) => Math.min(i + 1, Math.max(0, matches.length - 1)));
    } else if (e.key === "ArrowUp") {
      setActive((i) => Math.max(i - 1, 0));
    } else if (e.key === "Enter") {
      run(matches[safeActive]);
    } else {
      return;
    }
    e.preventDefault();
  };

  return (
    <div className="flex flex-col gap-3">
      <input
        autoFocus
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setActive(0);
        }}
        onKeyDown={onKeyDown}
        placeholder="Type a command…"
        className="soft-inset border border-line bg-surface-2 px-3 py-2 text-sm focus:border-accent focus:outline-none"
      />
      <ul ref={listRef} role="listbox" className="flex max-h-80 flex-col overflow-y-auto">
        {matches.map((c, i) => (
          <li
            key={c.id}
            role="option"
            aria-selected={i === safeActive}
            onMouseEnter={() => setActive(i)}
            onClick={() => run(c)}
            className={`flex cursor-pointer items-center justify-between gap-3 px-3 py-1.5 text-sm ${
              i === safeActive ? "bg-accent/15 text-fg" : "text-muted"
            }`}
          >
            <span>
              <span className="mr-2 text-[11px] text-muted/70">{c.group}</span>
              {c.title}
            </span>
            {c.combo && <Kbd>{keyLabel(c.combo)}</Kbd>}
          </li>
        ))}
        {matches.length === 0 && (
          <li className="px-3 py-2 text-sm text-muted">No matching command.</li>
        )}
      </ul>
    </div>
  );
}

/** Ctrl+K: type to filter every command, ↑/↓ to move, Enter to run, Esc to close. */
export function CommandPalette({ commands }: CommandPaletteProps) {
  const { paletteOpen: open, setPaletteOpen } = useUiStore();
  const close = () => setPaletteOpen(false);
  useKeybind(KEYBINDS.commandPalette, close, open);

  return (
    <Modal open={open} onClose={close} title="Commands" widthClass="max-w-lg" soft>
      <PaletteBody commands={commands} onClose={close} />
    </Modal>
  );
}

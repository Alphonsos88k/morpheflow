import { useEffect, useRef } from "react";
import { isTypingTarget, matchesCombo } from "../../hooks/useKeybind.ts";
import type { Command } from "./useCommands.ts";

/**
 * One global keydown listener that runs the command bound to the pressed combo.
 * Ctrl-combos work everywhere; other combos are ignored while typing (unless `inInputs` is set).
 * @param commands - From useCommands().
 * @param enabled - Off while a modal handles its own keys (e.g. the palette or Settings).
 */
export function useCommandKeybinds(commands: Command[], enabled = true): void {
  // Latest commands without re-adding the listener every render.
  const ref = useRef(commands);
  useEffect(() => {
    ref.current = commands;
  });

  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      const command = ref.current.find(
        (c) => c.combo && matchesCombo(e, c.combo) && (c.when?.() ?? true),
      );
      if (!command?.combo) return;
      const allowInInputs = command.inInputs ?? command.combo.startsWith("ctrl+");
      if (!allowInInputs && isTypingTarget(e.target)) return;
      e.preventDefault();
      command.run();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [enabled]);
}

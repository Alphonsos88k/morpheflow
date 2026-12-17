import { useEffect } from "react";
import { Backdrop } from "./components/layout/Backdrop.tsx";
import { StatusBar } from "./components/layout/StatusBar.tsx";
import { StepRail } from "./components/layout/StepRail.tsx";
import { TopBar } from "./components/layout/TopBar.tsx";
import { ErrorBoundary, Toaster } from "./components/ui/index.ts";
import { CommandPalette } from "./features/commands/CommandPalette.tsx";
import { useCommandKeybinds } from "./features/commands/useCommandKeybinds.ts";
import { useCommands } from "./features/commands/useCommands.ts";
import { watchServices } from "./features/services/watchServices.ts";
import { useAutosave } from "./features/session/useAutosave.ts";
import { SettingsPanel } from "./features/settings/SettingsPanel.tsx";
import { SetupCards } from "./features/setup/SetupCards.tsx";
import { StepView } from "./features/steps/StepView.tsx";
import { useCustomModelStore } from "./stores/customModelStore.ts";
import { startServicePolling } from "./stores/serviceStore.ts";
import { useSettingsStore } from "./stores/settingsStore.ts";
import { startSetupChecks, useSetupStore } from "./stores/setupStore.ts";
import { useUiStore } from "./stores/uiStore.ts";

/** Root application layout uniting navigation, step editor, modals, setup checks, and status bar. */
export function App() {
  const commands = useCommands();
  const modalOpen = useUiStore((s) => s.paletteOpen || s.settingsOpen);
  useCommandKeybinds(commands, !modalOpen);
  useAutosave();

  useEffect(() => {
    void useSettingsStore.getState().load();
    void useCustomModelStore.getState().load();
    const stopWatching = watchServices();
    const stopPolling = startServicePolling();
    const stopSetupChecks = startSetupChecks();
    const stopSettingsWatch = useSettingsStore.subscribe((s, prev) => {
      if (!prev.settings || !s.settings || s.settings === prev.settings) return;
      const smChanged =
        s.settings.comfy.stabilityMatrixEnabled !== prev.settings.comfy.stabilityMatrixEnabled ||
        s.settings.comfy.stabilityMatrixDir !== prev.settings.comfy.stabilityMatrixDir;
      const pathsChanged =
        smChanged ||
        s.settings.comfy.workingDir !== prev.settings.comfy.workingDir ||
        s.settings.comfy.launchCommand !== prev.settings.comfy.launchCommand ||
        s.settings.blender.exePath !== prev.settings.blender.exePath ||
        s.settings.app.updateCheck !== prev.settings.app.updateCheck;
      if (pathsChanged) void useSetupStore.getState().check();
      const alreadySyncedDir = useCustomModelStore.getState().detectedDir;
      if (
        smChanged &&
        !(
          s.settings.comfy.stabilityMatrixEnabled &&
          alreadySyncedDir &&
          s.settings.comfy.stabilityMatrixDir === alreadySyncedDir
        )
      ) {
        void useCustomModelStore.getState().load(true);
      }
    });
    return () => {
      stopWatching();
      stopPolling();
      stopSetupChecks();
      stopSettingsWatch();
    };
  }, []);

  return (
    <div className="flex h-full flex-col">
      <TopBar />
      <div className="flex min-h-0 flex-1">
        <StepRail />
        {/* The backdrop stays put; only the content above it scrolls. */}
        <div className="relative min-w-0 flex-1">
          <Backdrop />
          <main className="relative h-full overflow-y-auto">
            <ErrorBoundary>
              <StepView />
            </ErrorBoundary>
          </main>
        </div>
      </div>
      <ErrorBoundary>
        <SettingsPanel />
      </ErrorBoundary>
      <CommandPalette commands={commands} />
      <SetupCards />
      <StatusBar />
      <Toaster />
    </div>
  );
}

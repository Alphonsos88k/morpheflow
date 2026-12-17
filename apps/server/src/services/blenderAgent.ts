import { generateText, isStepCount } from "ai";
import type { AgentStep, BlenderRunRequest, BlenderRunResponse } from "@morpheflow/spec";
import { AppError } from "../lib/errors.ts";
import { blenderStatus } from "./blender.ts";
import {
  captureViewportScreenshot,
  loadRecipes,
  saveBlendVersion,
  withMcpClient,
} from "./blenderMcp.ts";
import { recordUsage } from "./cost.ts";
import { resolveTaskModel } from "./llm.ts";
import { sessionDir } from "./sessions.ts";
import { getSettings } from "./settingsStore.ts";
import { loadSystemPrompt } from "./systemPrompts.ts";

/** Longest tool-input preview shown in the live log. */
const SUMMARY_LENGTH = 120;

let activeController: AbortController | null = null;

/**
 * Whether a Blender agent build or iterate run is currently executing.
 * @returns True while an active run has not completed or aborted.
 */
export function isBlenderAgentRunning(): boolean {
  return activeController !== null;
}

/**
 * Stops the currently running Blender agent loop, if any.
 * @returns True if an active run was signaled to stop, false if idle.
 */
export function stopBlenderAgent(): boolean {
  if (!activeController) return false;
  activeController.abort();
  return true;
}

/** Builds structured input data for the Blender agent (instructions live in `blender_agent.md`). */
function buildAgentPrompt(request: BlenderRunRequest): string {
  const parts = [`Mode: ${request.mode}`, `Request: ${request.prompt}`];
  if (request.scene) parts.push(`Scene Spec:\n${JSON.stringify(request.scene, null, 2)}`);
  if (request.buildPlan?.trim() && request.mode === "build") {
    parts.push(`Approved Build Plan:\n${request.buildPlan.trim()}`);
  }
  return parts.join("\n\n");
}

/** Summarizes MCP tool calls from an AI SDK result for the live UI log. */
function collectAgentSteps(
  steps: { toolCalls: { toolName: string; input: unknown }[] }[],
): AgentStep[] {
  return steps.flatMap((step) =>
    step.toolCalls.map((call) => ({
      tool: call.toolName,
      summary: JSON.stringify(call.input).slice(0, SUMMARY_LENGTH),
    })),
  );
}

/**
 * Runs the Blender agent: saves a .blend backup, lets the LLM call blender-mcp tools until done
 * or stopped, and captures a viewport preview screenshot.
 * @param request - Prompt, session ID, Scene Spec, optional build plan, and build/iterate mode.
 * @returns Tool log, final summary, token usage, backup path, and viewport screenshot.
 * @throws AppError when Blender is offline, another run is active, or the run is stopped.
 */
export async function runBlenderAgent(request: BlenderRunRequest): Promise<BlenderRunResponse> {
  if (activeController) throw new AppError("A Blender agent run is already in progress.", 409);
  const controller = new AbortController();
  activeController = controller;

  try {
    if ((await blenderStatus()) !== "up")
      throw new AppError("Blender isn't running or the MCP addon isn't started.", 503);
    if (controller.signal.aborted) throw new AppError("Blender run stopped.", 409);

    const { model, choice } = resolveTaskModel("blenderAgent");
    const folder = sessionDir(request.sessionId);
    const blendVersion = await saveBlendVersion(folder);
    await loadRecipes();
    const tools = await withMcpClient((client) => client.tools());
    if (controller.signal.aborted) throw new AppError("Blender run stopped.", 409);

    const result = await generateText({
      model,
      system: loadSystemPrompt("blender_agent"),
      prompt: buildAgentPrompt(request),
      tools,
      stopWhen: isStepCount(getSettings().blender.stepBudget),
      abortSignal: controller.signal,
    });
    if (controller.signal.aborted) throw new AppError("Blender run stopped.", 409);

    const screenshot = await captureViewportScreenshot(folder);
    if (controller.signal.aborted) throw new AppError("Blender run stopped.", 409);

    const usage = recordUsage("blenderAgent", choice.provider, choice.model, result.totalUsage);
    return {
      steps: collectAgentSteps(result.steps),
      finalText: result.text,
      usage,
      blendVersion,
      screenshot,
    };
  } catch (err) {
    if (controller.signal.aborted || (err instanceof Error && err.name === "AbortError")) {
      throw new AppError("Blender run stopped.", 409);
    }
    throw err;
  } finally {
    if (activeController === controller) activeController = null;
  }
}

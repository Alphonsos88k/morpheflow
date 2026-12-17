import fs from "node:fs";
import path from "node:path";
import { createMCPClient, type MCPClient } from "@ai-sdk/mcp";
import { Experimental_StdioMCPTransport } from "@ai-sdk/mcp/mcp-stdio";
import type { BlenderUndoResponse } from "@morpheflow/spec";
import { AppError, errorMessage } from "../lib/errors.ts";
import { findExecutable } from "../lib/findExecutable.ts";
import { log } from "../lib/logger.ts";
import { fromRoot } from "../lib/paths.ts";
import { getSettings, onSettingsChange } from "./settingsStore.ts";

/** blender-mcp's tool that runs Python inside Blender. */
export const EXECUTE_CODE_TOOL = "execute_blender_code";
const VIEWPORT_SHOT_TOOL = "get_viewport_screenshot";
const BLEND_BACKUP_RE = /^v(\d{3,})\.blend$/;

let client: MCPClient | null = null;
let clientPromise: Promise<MCPClient> | null = null;
let clientEpoch = 0;

/**
 * Connected MCP client for blender-mcp; deduplicates concurrent initializations and reuses
 * the live connection across calls.
 * @returns Active MCPClient instance.
 * @throws AppError when the MCP server fails to start.
 */
export async function getMcpClient(): Promise<MCPClient> {
  if (client) return client;
  if (clientPromise) return clientPromise;
  const epoch = clientEpoch;
  const { mcpCommand, mcpArgs, host, port } = getSettings().blender;
  const pending = createMCPClient({
    transport: new Experimental_StdioMCPTransport({
      command: findExecutable(mcpCommand),
      args: mcpArgs,
      env: { ...process.env, BLENDER_HOST: host, BLENDER_PORT: String(port) } as Record<
        string,
        string
      >,
    }),
  })
    .then(async (created) => {
      if (epoch !== clientEpoch) {
        await created.close().catch(() => undefined);
        throw new AppError("Blender MCP connection was reset during startup.", 503);
      }
      client = created;
      return created;
    })
    .catch((err) => {
      if (err instanceof AppError) throw err;
      throw new AppError(
        `Couldn't start the Blender MCP server ("${mcpCommand} ${mcpArgs.join(" ")}"). ` +
          `Is it installed? (default needs "uv": https://docs.astral.sh/uv/). Details: ${errorMessage(err)}`,
        503,
      );
    })
    .finally(() => {
      if (clientPromise === pending) clientPromise = null;
    });
  clientPromise = pending;
  return pending;
}

/** Closes the MCP connection; the next call reconnects with current settings. */
export async function resetMcpClient(): Promise<void> {
  clientEpoch++;
  const old = client;
  client = null;
  clientPromise = null;
  await old?.close().catch(() => undefined);
}

onSettingsChange(() => void resetMcpClient());

/**
 * Runs `fn` with the MCP client. If the connection has dropped (blender-mcp exited, pipe closed),
 * reconnects once and retries, so a restarted Blender/MCP server recovers without user action.
 * @param fn - Work that needs the client.
 * @returns Result of `fn`.
 */
export async function withMcpClient<T>(fn: (client: MCPClient) => Promise<T>): Promise<T> {
  try {
    return await fn(await getMcpClient());
  } catch (err) {
    if (!/closed|not connected|EPIPE|ECONNRESET|terminated/i.test(errorMessage(err))) throw err;
    log.warn("Blender MCP connection lost; reconnecting once.", errorMessage(err));
    await resetMcpClient();
    return fn(await getMcpClient());
  }
}

/**
 * Names of the tools blender-mcp offers.
 * @returns Array of registered MCP tool names.
 */
export async function listBlenderTools(): Promise<string[]> {
  const { tools } = await withMcpClient((c) => c.listTools());
  return tools.map((t) => t.name);
}

/**
 * Runs Python inside Blender through blender-mcp.
 * @param code - Python source; `bpy` is available.
 * @throws AppError when Blender reports an error.
 */
export async function runBlenderCode(code: string): Promise<void> {
  const result = await withMcpClient((c) =>
    c.callTool({ name: EXECUTE_CODE_TOOL, arguments: { code } }),
  );
  if (result.isError) {
    const parts = Array.isArray(result.content) ? (result.content as { text?: unknown }[]) : [];
    const text = parts.map((c) => (typeof c.text === "string" ? c.text : "")).join(" ");
    throw new AppError(`Blender reported an error: ${text.slice(0, 300)}`, 502);
  }
}

/**
 * Makes our recipe package importable inside Blender (`from morphe_recipes import ...`).
 * Safe to call repeatedly; it also reloads recipes so edits apply without restarting Blender.
 */
export async function loadRecipes(): Promise<void> {
  const dir = fromRoot(getSettings().blender.recipesDir).replaceAll("\\", "/");
  await runBlenderCode(
    [
      "import sys, importlib",
      `p = r"${dir}"`,
      "if p not in sys.path: sys.path.insert(0, p)",
      "import morphe_recipes",
      "importlib.reload(morphe_recipes)",
    ].join("\n"),
  );
}

/** Lists `v###.blend` backup entries inside `folder`, sorted numerically oldest to newest. */
function listBlendEntries(folder: string): { num: number; file: string }[] {
  if (!fs.existsSync(folder)) return [];
  const entries: { num: number; file: string }[] = [];
  for (const name of fs.readdirSync(folder)) {
    const match = name.match(BLEND_BACKUP_RE);
    if (!match) continue;
    entries.push({
      num: Number(match[1]),
      file: path.join(folder, name).replaceAll("\\", "/"),
    });
  }
  return entries.sort((a, b) => a.num - b.num);
}

/**
 * Saves a copy of the current Blender scene as the next `v###.blend` in the session folder,
 * so a bad AI change can be undone (designs.md §3.10).
 * @param folder - Session folder (absolute).
 * @returns The saved file's path, or null if Blender couldn't save.
 */
export async function saveBlendVersion(folder: string): Promise<string | null> {
  const entries = listBlendEntries(folder);
  const nextNum = (entries.at(-1)?.num ?? 0) + 1;
  const file = path
    .join(folder, `v${String(nextNum).padStart(3, "0")}.blend`)
    .replaceAll("\\", "/");
  try {
    await runBlenderCode(`import bpy\nbpy.ops.wm.save_as_mainfile(filepath=r"${file}", copy=True)`);
    return file;
  } catch (err) {
    log.warn("Couldn't save .blend version before the AI run.", errorMessage(err));
    return null;
  }
}

/**
 * Reverts Blender to the latest `v###.blend` backup and removes it from disk so repeated
 * undos step back through earlier runs.
 * @param folder - Session folder (absolute).
 * @returns Restored backup path and remaining backups on disk.
 * @throws AppError when no `.blend` backup exists or opening it fails.
 */
export async function restoreBlendVersion(folder: string): Promise<BlenderUndoResponse> {
  const files = listBlendEntries(folder).map((e) => e.file);
  const latest = files.pop();
  if (!latest) throw new AppError("No saved .blend backups to revert to.");
  await runBlenderCode(`import bpy\nbpy.ops.wm.open_mainfile(filepath=r"${latest}")`);
  try {
    if (fs.existsSync(latest)) fs.unlinkSync(latest);
  } catch (err) {
    log.warn("Reverted Blender file, but couldn't remove backup file.", errorMessage(err));
  }
  await loadRecipes().catch((err) =>
    log.warn("Reloading recipes after undo failed.", errorMessage(err)),
  );
  return { restoredVersion: latest, remainingVersions: files };
}

/** Tries blender-mcp's screenshot tool first; returns null when unavailable. */
async function captureMcpScreenshot(): Promise<string | null> {
  try {
    const res = await withMcpClient((c) =>
      c.callTool({ name: VIEWPORT_SHOT_TOOL, arguments: { max_size: 768 } }),
    );
    if (res.isError) return null;
    const items = Array.isArray(res.content)
      ? (res.content as { type?: unknown; data?: unknown; mimeType?: unknown }[])
      : [];
    const img = items.find(
      (item) => item.type === "image" && typeof item.data === "string" && item.data.length > 0,
    );
    if (!img || typeof img.data !== "string") return null;
    const mime = typeof img.mimeType === "string" ? img.mimeType : "image/png";
    return `data:${mime};base64,${img.data}`;
  } catch {
    return null;
  }
}

/** Renders a 768px viewport OpenGL fallback image to `folder/viewport.png`. */
async function captureOpenglScreenshot(folder: string): Promise<string | null> {
  const outFile = path.join(folder, "viewport.png").replaceAll("\\", "/");
  try {
    fs.rmSync(outFile, { force: true });
    await runBlenderCode(
      [
        "import bpy",
        "r = bpy.context.scene.render",
        "prev = (r.filepath, r.resolution_x, r.resolution_y, r.resolution_percentage, r.image_settings.file_format)",
        "try:",
        `    r.filepath = r"${outFile}"`,
        "    r.resolution_x, r.resolution_y, r.resolution_percentage = 768, 432, 100",
        "    r.image_settings.file_format = 'PNG'",
        "    res = bpy.ops.render.opengl(write_still=True)",
        "    if 'FINISHED' not in res: raise RuntimeError(f'OpenGL render returned {res}')",
        "finally:",
        "    r.filepath, r.resolution_x, r.resolution_y, r.resolution_percentage, r.image_settings.file_format = prev",
      ].join("\n"),
    );
    if (!fs.existsSync(outFile)) return null;
    return `data:image/png;base64,${fs.readFileSync(outFile).toString("base64")}`;
  } catch {
    return null;
  }
}

/**
 * Captures a 768px viewport preview image from Blender as a data URI, first via MCP's
 * `get_viewport_screenshot` tool and falling back to an OpenGL render if needed.
 * @param folder - Session folder where fallback renders are written.
 * @returns Data URI (`data:image/png;base64,...`) or null if unavailable.
 */
export async function captureViewportScreenshot(folder: string): Promise<string | null> {
  return (await captureMcpScreenshot()) ?? (await captureOpenglScreenshot(folder));
}

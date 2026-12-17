import { Hono } from "hono";
import {
  BlenderRunRequestSchema,
  BlenderUndoRequestSchema,
  type BlenderToolsResponse,
} from "@morpheflow/spec";
import { AppError } from "../lib/errors.ts";
import { launchBlender } from "../services/blender.ts";
import {
  isBlenderAgentRunning,
  runBlenderAgent,
  stopBlenderAgent,
} from "../services/blenderAgent.ts";
import { listBlenderTools, restoreBlendVersion } from "../services/blenderMcp.ts";
import { sessionDir } from "../services/sessions.ts";

export const blenderRoutes = new Hono()
  .post("/launch", async (c) => {
    await launchBlender();
    return c.json({ ok: true });
  })
  .get("/tools", async (c) => c.json<BlenderToolsResponse>({ tools: await listBlenderTools() }))
  .post("/run", async (c) => {
    const request = BlenderRunRequestSchema.parse(await c.req.json());
    return c.json(await runBlenderAgent(request));
  })
  .post("/stop", (c) => c.json({ stopped: stopBlenderAgent() }))
  .post("/undo", async (c) => {
    if (isBlenderAgentRunning()) {
      throw new AppError("Stop or wait for the current Blender run before undoing.", 409);
    }
    const { sessionId } = BlenderUndoRequestSchema.parse(await c.req.json());
    return c.json(await restoreBlendVersion(sessionDir(sessionId, false)));
  });

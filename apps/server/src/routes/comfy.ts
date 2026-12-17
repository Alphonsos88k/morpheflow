import fs from "node:fs";
import path from "node:path";
import { Hono } from "hono";
import { z } from "zod";
import {
  ComfyGenerateRequestSchema,
  type ComfyGenerateResponse,
  type ComfyLorasResponse,
} from "@morpheflow/spec";
import { AppError } from "../lib/errors.ts";
import { getCivitaiSfwAssist } from "../services/civitaiAssist.ts";
import { fetchComfyImage, generateImages, launchComfy, listComfyLoras } from "../services/comfy.ts";
import { getStabilityMatrixStatus, resolvePreviewFilePath } from "../services/stabilityMatrix.ts";

const PREVIEW_MIME: Record<string, string> = {
  ".png": "image/png",
  ".webp": "image/webp",
  ".jpeg": "image/jpeg",
  ".jpg": "image/jpeg",
};

const PreviewQuerySchema = z.object({
  kind: z.enum(["checkpoint", "diffusion_model", "lora"]),
  file: z.string().trim().min(1),
});

const AssistQuerySchema = z.object({
  model: z.string().trim().min(1),
  kind: z.enum(["checkpoint", "diffusion_model", "lora"]).optional(),
});

/** HTTP routes for ComfyUI launching, Stability Matrix model/preview discovery, SFW assist, and image generation. */
export const comfyRoutes = new Hono()
  .post("/launch", async (c) => {
    await launchComfy();
    return c.json({ ok: true });
  })
  .get("/stability-matrix", (c) => {
    const sync = c.req.query("refresh") === "1";
    return c.json(getStabilityMatrixStatus(sync));
  })
  .get("/models/preview", (c) => {
    const parsed = PreviewQuerySchema.safeParse({
      kind: c.req.query("kind"),
      file: c.req.query("file"),
    });
    if (!parsed.success) throw new AppError("Invalid model preview query.", 400);
    const previewPath = resolvePreviewFilePath(parsed.data.kind, parsed.data.file);
    if (!previewPath || !fs.existsSync(previewPath)) throw new AppError("Preview not found.", 404);
    const mime = PREVIEW_MIME[path.extname(previewPath).toLowerCase()] ?? "image/jpeg";
    return new Response(fs.readFileSync(previewPath), {
      headers: { "Content-Type": mime, "Cache-Control": "public, max-age=3600" },
    });
  })
  .get("/civitai-assist", async (c) => {
    const parsed = AssistQuerySchema.safeParse({
      model: c.req.query("model"),
      kind: c.req.query("kind") || undefined,
    });
    if (!parsed.success) throw new AppError("Missing custom model filename.", 400);
    return c.json(await getCivitaiSfwAssist(parsed.data.model, parsed.data.kind));
  })
  .get("/loras", async (c) => c.json<ComfyLorasResponse>({ loras: await listComfyLoras() }))
  .post("/generate", async (c) => {
    const request = ComfyGenerateRequestSchema.parse(await c.req.json());
    return c.json<ComfyGenerateResponse>({ images: await generateImages(request) });
  })
  .get("/view", async (c) => {
    const query = new URL(c.req.url).search.slice(1);
    if (!query) throw new AppError("Missing ComfyUI image query.", 400);
    const upstream = await fetchComfyImage(query);
    return new Response(upstream.body, {
      status: upstream.status,
      headers: { "Content-Type": upstream.headers.get("Content-Type") ?? "image/png" },
    });
  });

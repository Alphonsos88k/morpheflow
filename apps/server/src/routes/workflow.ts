import { Hono } from "hono";
import {
  BuildPlanRequestSchema,
  ClarifyRequestSchema,
  EnhanceRequestSchema,
  SuggestionsRequestSchema,
} from "@morpheflow/spec";
import {
  runBuildPlan,
  runClarify,
  runEnhancePrompt,
  runSuggestions,
} from "../services/workflowAi.ts";

export const workflowRoutes = new Hono()
  .post("/clarify", async (c) => {
    const body = ClarifyRequestSchema.parse(await c.req.json());
    return c.json(await runClarify(body));
  })
  .post("/enhance", async (c) => {
    const body = EnhanceRequestSchema.parse(await c.req.json());
    return c.json(await runEnhancePrompt(body));
  })
  .post("/plan", async (c) => {
    const body = BuildPlanRequestSchema.parse(await c.req.json());
    return c.json(await runBuildPlan(body));
  })
  .post("/suggestions", async (c) => {
    const body = SuggestionsRequestSchema.parse(await c.req.json());
    return c.json(await runSuggestions(body));
  });

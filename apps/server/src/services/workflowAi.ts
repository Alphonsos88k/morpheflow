import fs from "node:fs";
import path from "node:path";
import { generateText } from "ai";
import {
  ClarifyOutputSchema,
  EnhanceOutputSchema,
  PromptAssistOutputSchema,
  SuggestionsOutputSchema,
  type BuildPlanRequest,
  type BuildPlanResponse,
  type ClarifyRequest,
  type ClarifyResponse,
  type EnhanceRequest,
  type EnhanceResponse,
  type PromptAssistRequest,
  type PromptAssistResponse,
  type RecommendedComfySettings,
  type SuggestionsRequest,
  type SuggestionsResponse,
} from "@morpheflow/spec";
import { fromRoot } from "../lib/paths.ts";
import { generateJson } from "./aiJson.ts";
import { getCivitaiSfwAssist } from "./civitaiAssist.ts";
import { recordUsage } from "./cost.ts";
import { resolveTaskModel } from "./llm.ts";
import { getSettings } from "./settingsStore.ts";
import { loadSystemPrompt } from "./systemPrompts.ts";

/** Scans from `openIndex` (`(`) to its matching `)`, respecting quoted string literals. */
function extractBalancedParens(text: string, openIndex: number): string | null {
  let depth = 0;
  let quote: string | null = null;
  for (let i = openIndex; i < text.length; i++) {
    const ch = text[i];
    if (quote) {
      if (ch === "\\" && i + 1 < text.length) i++;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") quote = ch;
    else if (ch === "(") depth++;
    else if (ch === ")") {
      depth--;
      if (depth === 0) return text.slice(openIndex + 1, i);
    }
  }
  return null;
}

/**
 * Extracts public Python `def <name>(...)` signatures from source, handling nested tuples
 * and multiline parameter lists while excluding `_private` helpers.
 * @param source - Python module source text.
 * @returns Formatted signatures like `setup_scene(clear_default: bool = True, ...)`.
 */
export function parseRecipeSignatures(source: string): string[] {
  const recipes: string[] = [];
  for (const match of source.matchAll(/^def\s+([a-zA-Z0-9_]+)\s*\(/gm)) {
    const name = match[1];
    if (!name || name.startsWith("_")) continue;
    const rawParams = extractBalancedParens(source, match.index + match[0].length - 1);
    if (rawParams === null) continue;
    const params = rawParams.replace(/\s+/g, " ").trim();
    recipes.push(`${name}(${params})`);
  }
  return recipes;
}

/**
 * Reads public Python recipe signatures from `morphe_recipes/__init__.py`
 * so the build plan prompt knows what helpers are available.
 * @returns List of public recipe signatures.
 */
export function listAvailableRecipes(): string[] {
  const file = path.join(
    fromRoot(getSettings().blender.recipesDir),
    "morphe_recipes",
    "__init__.py",
  );
  if (!fs.existsSync(file)) return [];
  return parseRecipeSignatures(fs.readFileSync(file, "utf8"));
}

/**
 * Step 2 (Clarify): asks 3–5 plain-language questions + twist ideas for a rough prompt.
 * @param request - Raw idea and target image-model family.
 * @returns Validated Clarify questions/suggestions and token usage.
 */
export async function runClarify(request: ClarifyRequest): Promise<ClarifyResponse> {
  const { data, usage } = await generateJson({
    task: "promptEnhancer",
    prompt: "clarify",
    vars: { prompt: request.prompt, target_model_family: request.modelFamily },
    schema: ClarifyOutputSchema,
  });
  return { data, usage };
}

const formatRecommendedSummary = (rec: RecommendedComfySettings): string =>
  [
    rec.sampler ? `Sampler: ${rec.sampler}` : null,
    rec.steps ? `Steps: ${rec.steps}` : null,
    rec.cfgScale ? `CFG: ${rec.cfgScale}` : null,
    rec.resolution ? `Size: ${rec.resolution}` : null,
  ]
    .filter(Boolean)
    .join(" · ") || "None";

/**
 * Step 3 (Prompt Assist): tunes positive/negative prompts and sampler settings for a selected
 * custom model using its sidecar notes and Civitai SFW reference examples.
 * @param request - User idea, selected custom checkpoint, model family fallback, and prompt drafts.
 * @returns Adapted prompt JSON and token usage.
 */
export async function runPromptAssist(request: PromptAssistRequest): Promise<PromptAssistResponse> {
  const assist = await getCivitaiSfwAssist(request.customCheckpoint);
  const model = assist.model;
  const examples =
    assist.examples
      .slice(0, 4)
      .map(
        (ex, i) =>
          `Example ${i + 1} (${ex.sampler ?? "default"}, ${ex.steps ?? "?"} steps, CFG ${ex.cfgScale ?? "?"}):\n  Positive: ${ex.prompt}\n  Negative: ${ex.negativePrompt || "none"}`,
      )
      .join("\n") || "None";

  const { data, usage } = await generateJson({
    task: "promptEnhancer",
    prompt: "prompt_assist",
    vars: {
      prompt: request.prompt,
      model_name: model?.displayName ?? request.customCheckpoint,
      model_family: model?.modelFamily ?? request.modelFamily,
      base_model: model?.baseModelRaw ?? "Unknown",
      trained_words: model?.trainedWords.join(", ") || "None",
      usage_notes: model?.usageNotes || "None",
      recommended_settings: formatRecommendedSummary(assist.recommendedSettings),
      examples,
      current_positive: request.currentPositive || "None",
      current_negative: request.currentNegative || "None",
    },
    schema: PromptAssistOutputSchema,
  });
  return { data, usage };
}

/**
 * Step 3 (Enhanced prompt): turns raw idea + Clarify answers into model-tuned image prompts
 * and a Scene Spec summary.
 * @param request - Idea, Q&A answers, and target image-model family.
 * @returns Validated prompt/scene JSON and token usage.
 */
export async function runEnhancePrompt(request: EnhanceRequest): Promise<EnhanceResponse> {
  const answers = request.answers.map((a) => `- ${a.question}: ${a.answer}`).join("\n") || "None";
  const { data, usage } = await generateJson({
    task: "promptEnhancer",
    prompt: "enhance_prompt",
    vars: {
      prompt: request.prompt,
      answers,
      target_model_family: request.modelFamily,
    },
    schema: EnhanceOutputSchema,
  });
  return { data, usage };
}

/**
 * Step 6 (Build plan): generates a short plain-language Blender plan from the Scene Spec.
 * @param request - Current Scene Spec.
 * @returns Plain-language build plan text and token usage.
 * @throws AppError when the `buildPlan` model or its API key is missing.
 */
export async function runBuildPlan(request: BuildPlanRequest): Promise<BuildPlanResponse> {
  const { model, choice } = resolveTaskModel("buildPlan");
  const recipes = listAvailableRecipes().join(", ") || "None";
  const prompt = loadSystemPrompt("build_plan", {
    scene_spec: JSON.stringify(request.scene, null, 2),
    inspiration: "None",
    recipes,
  });
  const result = await generateText({ model, prompt });
  const usage = recordUsage("buildPlan", choice.provider, choice.model, result.totalUsage);
  return { plan: result.text.trim(), usage };
}

/**
 * Step 8 (Iterate): suggests 3–5 concrete one-edit ideas based on the scene and recent edits.
 * @param request - Scene summary and recent user edits.
 * @returns Validated suggestion chips and token usage.
 */
export async function runSuggestions(request: SuggestionsRequest): Promise<SuggestionsResponse> {
  const { data, usage } = await generateJson({
    task: "suggestions",
    prompt: "suggestions",
    vars: {
      scene_summary: request.sceneSummary,
      recent_edits: request.recentEdits.join("; ") || "None",
    },
    schema: SuggestionsOutputSchema,
  });
  return { data, usage };
}

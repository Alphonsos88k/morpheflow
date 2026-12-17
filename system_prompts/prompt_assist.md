<!-- Step 3 Prompt Assist. Vars: prompt, model_name, model_family, base_model, trained_words, usage_notes, recommended_settings, examples, current_positive, current_negative. Output: JSON below. -->

Adapt the user's scene prompt for a specific custom image model using its metadata and strictly SFW reference examples.

Scene idea: {{prompt}}
Target custom model: {{model_name}} (family: {{model_family}}, base: {{base_model}})
Trigger words: {{trained_words}}
Model usage notes: {{usage_notes}}
Aggregated SFW settings summary: {{recommended_settings}}
SFW reference examples and metadata:
{{examples}}

Current positive prompt: {{current_positive}}
Current negative prompt: {{current_negative}}

Instructions:

- Match the target model family's prompting style:
  - SDXL / Pony / Illustrious: concise structured tags (subject, framing, style, lighting) using `(term:1.2)` weights or `BREAK` when helpful, ordering important trigger words early.
  - Flux / SD3.5: natural descriptive sentences without quality/danbooru spam; keep `negative` empty (`""`) for Flux unless the model notes specifically require negatives.
  - Distilled / Turbo / Lightning models: honor lower step counts and low CFG recommendations from `usage_notes` or examples.
- Do NOT write inline `<lora:...>` syntax in `positive` (LoRAs are attached via ComfyUI LoRA nodes).
- Keep everything strictly SFW and strip any NSFW or irrelevant artist/watermark boilerplate copied from example prompts.
- Suggest practical `sampler`, `steps`, `cfgScale` (or `null` if unknown), and 2–4 concise usage notes grounded in the model notes and examples.

Reply with JSON only:
{"positive":"...","negative":"...","recommended":{"sampler":"...","steps":25,"cfgScale":7,"notes":["..."]}}

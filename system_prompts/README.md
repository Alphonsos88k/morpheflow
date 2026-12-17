# system_prompts

The instructions the AI gets at each stage. **Edit these to refine how morpheFlow thinks.** No code changes are needed; the server re-reads a file every time it's used.

| File                 | Used at step           | Job                                                                                                                                                                   |
| -------------------- | ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `clarify.md`         | 2 Clarify              | Ask 3–5 plain-language questions about a vague idea                                                                                                                   |
| `enhance_prompt.md`  | 3 Enhanced prompt      | Turn idea + answers into an image prompt for the target model family                                                                                                  |
| `prompt_assist.md`   | 3 Enhanced prompt      | Tune prompts & settings using Civitai SFW reference metadata and model tips                                                                                           |
| `vision_reading.md`  | 5 Inspiration board    | Read one image and say what it contributes                                                                                                                            |
| `build_plan.md`      | 6 Build plan           | Write the short plan the user approves before Blender runs                                                                                                            |
| `blender_agent.md`   | 7–8 Build / Iterate    | Drive Blender through MCP tools and recipes                                                                                                                           |
| `suggestions.md`     | 8 Iterate              | Offer 3–5 idea chips (e.g. "kitsune instead of fox?")                                                                                                                 |
| `comfy_suggestor.md` | 4 ComfyUI (side panel) | Advise on nodes/LoRAs/checkpoints; never installs anything                                                                                                            |
| `styles.md`          | 6–8 (shared)           | The looks Blender can build (voxel, low poly, PS1, toon, smooth, realistic) and render choices (full or low-res). Included by `build_plan.md` and `blender_agent.md`. |

## Rules

- `{{name}}` placeholders are filled in by the server. A missing value is an error, so typos surface immediately.
- `{{> file}}` pulls in `system_prompts/file.md` (e.g. `{{> styles}}`), so shared text lives in one place.
- Lines inside `<!-- -->` are notes for humans and are stripped before sending.
- Keep prompts short: every line is paid for on every call.
- When asking for JSON, show the exact shape. The server validates it.

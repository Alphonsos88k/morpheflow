import { afterEach, describe, expect, it, vi } from "vitest";

const comfySettingsState = vi.hoisted(() => ({
  url: "http://127.0.0.1:8188",
  workingDir: "",
  launchCommand: "",
  checkpoint: "",
  stabilityMatrixEnabled: false,
  stabilityMatrixDir: "",
}));

vi.mock("./settingsStore.ts", () => ({
  getSettings: () => ({ comfy: comfySettingsState }),
  updateSettings: vi.fn(),
}));

import {
  fillWorkflow,
  findComfyLaunch,
  listComfyLoras,
  splitBreakChunks,
  type ComfyWorkflow,
} from "./comfy.ts";

afterEach(() => {
  comfySettingsState.workingDir = "";
  comfySettingsState.launchCommand = "";
  comfySettingsState.checkpoint = "";
  comfySettingsState.stabilityMatrixEnabled = false;
  comfySettingsState.stabilityMatrixDir = "";
  vi.unstubAllGlobals();
});

const nodeMap = { positive: "6", negative: "7", sampler: "3", checkpoint: "4" };
const template: ComfyWorkflow = {
  "3": { class_type: "KSampler", inputs: { seed: 0, model: ["4", 0], positive: ["6", 0] } },
  "4": { class_type: "CheckpointLoaderSimple", inputs: { ckpt_name: "" } },
  "6": { class_type: "CLIPTextEncode", inputs: { text: "", clip: ["4", 1] } },
  "7": { class_type: "CLIPTextEncode", inputs: { text: "", clip: ["4", 1] } },
};
const empty = { positive: "", negative: "", seed: 0, checkpoint: "" };

describe("splitBreakChunks", () => {
  it("splits standalone BREAK keywords and trims edge punctuation", () => {
    expect(splitBreakChunks("tiger warrior BREAK dark dungeon BREAK torch light")).toEqual([
      "tiger warrior",
      "dark dungeon",
      "torch light",
    ]);
    expect(splitBreakChunks("  BREAK single prompt BREAK  ")).toEqual(["single prompt"]);
    expect(splitBreakChunks("cat, BREAK, BREAK, dog")).toEqual(["cat", "dog"]);
    expect(splitBreakChunks("BREAK BREAK")).toEqual([]);
    expect(splitBreakChunks("")).toEqual([]);
  });

  it("ignores lowercase 'break' and words containing 'break'", () => {
    expect(splitBreakChunks("daybreak light, break time")).toEqual(["daybreak light, break time"]);
  });
});

describe("fillWorkflow", () => {
  it("fills prompts, seed, and checkpoint without touching the template", () => {
    const filled = fillWorkflow(template, nodeMap, {
      positive: "cat",
      negative: "blurry",
      seed: 42,
      checkpoint: "sdxl.safetensors",
    });
    expect(filled["6"]?.inputs.text).toBe("cat");
    expect(filled["7"]?.inputs.text).toBe("blurry");
    expect(filled["3"]?.inputs.seed).toBe(42);
    expect(filled["4"]?.inputs.ckpt_name).toBe("sdxl.safetensors");
    expect(template["6"]?.inputs.text).toBe("");
  });

  it("writes empty string instead of literal BREAK when positive has no non-BREAK text", () => {
    const filled = fillWorkflow(template, nodeMap, {
      positive: "BREAK BREAK",
      negative: "",
      seed: 1,
      checkpoint: "sdxl.safetensors",
    });
    expect(filled["6"]?.inputs.text).toBe("");
  });

  it("chains ConditioningConcat nodes when positive prompt uses BREAK", () => {
    const filled = fillWorkflow(template, nodeMap, {
      positive: "tiger warrior BREAK dungeon interior BREAK warm torches",
      negative: "blurry",
      seed: 7,
      checkpoint: "sdxl.safetensors",
    });
    expect(filled["6"]?.inputs.text).toBe("tiger warrior");
    expect(filled["break_pos_1"]?.inputs.text).toBe("dungeon interior");
    expect(filled["break_pos_2"]?.inputs.text).toBe("warm torches");
    expect(filled["break_concat_1"]).toEqual({
      class_type: "ConditioningConcat",
      inputs: { conditioning_to: ["6", 0], conditioning_from: ["break_pos_1", 0] },
    });
    expect(filled["break_concat_2"]).toEqual({
      class_type: "ConditioningConcat",
      inputs: {
        conditioning_to: ["break_concat_1", 0],
        conditioning_from: ["break_pos_2", 0],
      },
    });
    expect(filled["3"]?.inputs.positive).toEqual(["break_concat_2", 0]);
  });

  it("chains LoraLoader nodes and shares their CLIP across encoders and BREAK chunks", () => {
    const filled = fillWorkflow(template, nodeMap, {
      positive: "tiger BREAK dungeon",
      negative: "blurry",
      seed: 9,
      checkpoint: "sdxl.safetensors",
      loras: [
        { name: "voxel.safetensors", strength: 0.7 },
        { name: "disabled.safetensors", strength: 0 },
        { name: "lighting.safetensors", strength: 0.5 },
      ],
    });
    expect(filled["lora_1"]).toEqual({
      class_type: "LoraLoader",
      inputs: {
        lora_name: "voxel.safetensors",
        strength_model: 0.7,
        strength_clip: 0.7,
        model: ["4", 0],
        clip: ["4", 1],
      },
    });
    expect(filled["lora_2"]).toEqual({
      class_type: "LoraLoader",
      inputs: {
        lora_name: "lighting.safetensors",
        strength_model: 0.5,
        strength_clip: 0.5,
        model: ["lora_1", 0],
        clip: ["lora_1", 1],
      },
    });
    expect(filled["lora_3"]).toBeUndefined();
    expect(filled["3"]?.inputs.model).toEqual(["lora_2", 0]);
    expect(filled["6"]?.inputs.clip).toEqual(["lora_2", 1]);
    expect(filled["7"]?.inputs.clip).toEqual(["lora_2", 1]);
    expect(filled["break_pos_1"]?.inputs.clip).toEqual(["lora_2", 1]);
  });

  it("names the missing node when the map doesn't fit the template", () => {
    expect(() => fillWorkflow(template, { ...nodeMap, positive: "99" }, empty)).toThrow(/"99"/);
  });

  it("supports UNETLoader models and rejects GGUF files on CheckpointLoaderSimple", () => {
    const unetTemplate: ComfyWorkflow = {
      "3": { class_type: "KSampler", inputs: { seed: 0, model: ["4", 0], positive: ["6", 0] } },
      "4": { class_type: "UNETLoader", inputs: { unet_name: "" } },
      "5": { class_type: "DualCLIPLoader", inputs: {} },
      "6": { class_type: "CLIPTextEncode", inputs: { text: "", clip: ["5", 0] } },
      "7": { class_type: "CLIPTextEncode", inputs: { text: "", clip: ["5", 0] } },
    };
    const filled = fillWorkflow(unetTemplate, nodeMap, {
      positive: "fox",
      negative: "",
      seed: 12,
      checkpoint: "flux.gguf",
      loras: [{ name: "style.safetensors", strength: 0.8 }],
    });
    expect(filled["4"]?.inputs.unet_name).toBe("flux.gguf");
    expect(filled["lora_1"]?.class_type).toBe("LoraLoaderModelOnly");
    expect(() =>
      fillWorkflow(template, nodeMap, {
        positive: "fox",
        negative: "",
        seed: 1,
        checkpoint: "flux.gguf",
      }),
    ).toThrow(/UNETLoader/);
  });
});

describe("findComfyLaunch", () => {
  it("uses explicit launchCommand when set in Settings", () => {
    comfySettingsState.launchCommand = "run_custom.bat";
    comfySettingsState.workingDir = "C:\\Comfy";
    expect(findComfyLaunch()).toEqual({ command: "run_custom.bat", cwd: "C:\\Comfy" });
  });
});

describe("listComfyLoras", () => {
  it("returns empty array when ComfyUI is unreachable", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("ECONNREFUSED")));
    await expect(listComfyLoras()).resolves.toEqual([]);
  });

  it("deduplicates Windows backslash and POSIX slash LoRA paths", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        text: async () =>
          JSON.stringify({
            LoraLoader: {
              input: {
                required: { lora_name: [["styles\\ink.safetensors", "styles/ink.safetensors"]] },
              },
            },
          }),
      }),
    );
    await expect(listComfyLoras()).resolves.toEqual(["styles\\ink.safetensors"]);
  });
});

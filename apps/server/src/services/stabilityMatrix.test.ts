import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

const mockState = vi.hoisted(() => ({
  stabilityMatrixEnabled: true,
  stabilityMatrixDir: "",
  workingDir: "",
}));

vi.mock("./settingsStore.ts", () => ({
  getSettings: () => ({
    comfy: {
      stabilityMatrixEnabled: mockState.stabilityMatrixEnabled,
      stabilityMatrixDir: mockState.stabilityMatrixDir,
      workingDir: mockState.workingDir,
    },
  }),
  updateSettings: vi.fn(),
}));

import {
  findStabilityMatrixComfy,
  mapBaseModelToFamily,
  resolvePreviewFilePath,
  resolveStabilityDataDir,
  scanStabilityMatrixModels,
  stripHtmlNotes,
} from "./stabilityMatrix.ts";

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "morpheflow-sm-test-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  mockState.stabilityMatrixEnabled = true;
  mockState.stabilityMatrixDir = "";
  mockState.workingDir = "";
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("mapBaseModelToFamily", () => {
  it("maps base model strings to morpheFlow ModelFamily values", () => {
    expect(mapBaseModelToFamily("Illustrious")).toBe("Illustrious");
    expect(mapBaseModelToFamily("NoobAI-XL")).toBe("Illustrious");
    expect(mapBaseModelToFamily("Pony Diffusion V6")).toBe("Pony");
    expect(mapBaseModelToFamily("Flux.1 D")).toBe("Flux");
    expect(mapBaseModelToFamily("SD 3.5 Large")).toBe("SD3.5");
    expect(mapBaseModelToFamily("SD 3 Medium")).toBe("SD3.5");
    expect(mapBaseModelToFamily("SDXL 1.0")).toBe("SDXL");
    expect(mapBaseModelToFamily(null)).toBe("SDXL");
    expect(mapBaseModelToFamily(undefined)).toBe("SDXL");
  });
});

describe("stripHtmlNotes", () => {
  it("strips HTML markup, decodes entities without leading newline spaces, and truncates", () => {
    const html =
      "<p>Use <b>clip skip 2</b> &amp; &quot;euler_a&quot;.</p><p>Avoid&nbsp;blur&lt;1&gt;.</p>";
    expect(stripHtmlNotes(html)).toBe('Use clip skip 2 & "euler_a".\nAvoid blur<1>.');
    expect(stripHtmlNotes("Line1<br/>Line2")).toBe("Line1\nLine2");
    expect(stripHtmlNotes("<p>Hello &#39;world&#39;</p>", 10)).toBe("Hello 'wo…");
  });
});

describe("resolveStabilityDataDir", () => {
  it("resolves both root and Data folders and rejects non-Stability directories", () => {
    const root = makeTempDir();
    const data = path.join(root, "Data");
    fs.mkdirSync(path.join(data, "Models"), { recursive: true });

    expect(resolveStabilityDataDir(root)).toBe(data);
    expect(resolveStabilityDataDir(data)).toBe(data);
    expect(resolveStabilityDataDir("")).toBeNull();
    expect(resolveStabilityDataDir(path.join(root, "missing"))).toBeNull();
    expect(resolveStabilityDataDir(makeTempDir())).toBeNull();
  });
});

describe("findStabilityMatrixComfy", () => {
  it("detects ComfyUI inside Data/Packages/ComfyUI and picks venv python when present", () => {
    const dataDir = makeTempDir();
    expect(findStabilityMatrixComfy(dataDir)).toBeNull();

    const comfyDir = path.join(dataDir, "Packages", "ComfyUI");
    fs.mkdirSync(comfyDir, { recursive: true });
    fs.writeFileSync(path.join(comfyDir, "main.py"), "# comfy\n");
    expect(findStabilityMatrixComfy(dataDir)).toEqual({
      workingDir: comfyDir,
      launchCommand: "python main.py",
    });

    const venvPy =
      process.platform === "win32"
        ? path.join(comfyDir, "venv", "Scripts", "python.exe")
        : path.join(comfyDir, "venv", "bin", "python");
    fs.mkdirSync(path.dirname(venvPy), { recursive: true });
    fs.writeFileSync(venvPy, "");
    expect(findStabilityMatrixComfy(dataDir)).toEqual({
      workingDir: comfyDir,
      launchCommand: `"${venvPy}" main.py`,
    });
  });
});

describe("scanStabilityMatrixModels and resolvePreviewFilePath", () => {
  it("scans checkpoints, .civitai.info, diffusion models, and LoRAs alphabetically", () => {
    const dataDir = makeTempDir();
    const sdDir = path.join(dataDir, "Models", "StableDiffusion");
    const dmDir = path.join(dataDir, "Models", "DiffusionModels");
    const loraDir = path.join(dataDir, "Models", "Lora", "styles");
    fs.mkdirSync(sdDir, { recursive: true });
    fs.mkdirSync(dmDir, { recursive: true });
    fs.mkdirSync(loraDir, { recursive: true });

    fs.writeFileSync(path.join(sdDir, "hassaku.safetensors"), "");
    fs.writeFileSync(path.join(sdDir, "hassaku.preview.jpeg"), "img");
    fs.writeFileSync(
      path.join(sdDir, "hassaku.cm-info.json"),
      JSON.stringify({
        ModelId: 101,
        ModelName: "Hassaku XL",
        VersionId: 202,
        VersionName: "v3.0",
        BaseModel: "Illustrious",
        TrainedWords: [],
        Tags: ["anime"],
        Hashes: { SHA256: "ABC123" },
      }),
    );
    fs.writeFileSync(
      path.join(sdDir, "hassaku.json"),
      JSON.stringify({
        modelVersions: [{ trainedWords: ["anime style"], description: "<p>Use Euler a</p>" }],
      }),
    );

    fs.writeFileSync(path.join(dmDir, "flux_dev.gguf"), "");
    fs.writeFileSync(
      path.join(dmDir, "flux_dev.civitai.info"),
      JSON.stringify({
        id: 777,
        modelId: 88,
        baseModel: "Flux.1 D",
        trainedWords: ["flux_tag"],
        model: { name: "Flux Dev", tags: ["flux"] },
      }),
    );
    fs.writeFileSync(path.join(loraDir, "ink_wash.safetensors"), "");

    const scanned = scanStabilityMatrixModels(dataDir);
    expect(scanned.checkpoints.map((m) => [m.displayName, m.modelFamily, m.kind])).toEqual([
      ["Flux Dev", "Flux", "diffusion_model"],
      ["Hassaku XL", "Illustrious", "checkpoint"],
    ]);

    const hassaku = scanned.checkpoints.find((m) => m.fileName === "hassaku.safetensors");
    expect(hassaku).toMatchObject({
      civitaiModelId: 101,
      civitaiVersionId: 202,
      trainedWords: ["anime style"],
      usageNotes: "Use Euler a",
    });

    const flux = scanned.checkpoints.find((m) => m.fileName === "flux_dev.gguf");
    expect(flux).toMatchObject({
      civitaiModelId: 88,
      civitaiVersionId: 777,
      trainedWords: ["flux_tag"],
    });

    expect(scanned.loras[0]).toMatchObject({
      fileName: "styles/ink_wash.safetensors",
      kind: "lora",
    });
  });

  it("enforces confinement and enabled gate in resolvePreviewFilePath", () => {
    const dataDir = makeTempDir();
    const sdDir = path.join(dataDir, "Models", "StableDiffusion");
    fs.mkdirSync(sdDir, { recursive: true });
    fs.writeFileSync(path.join(sdDir, "hassaku.safetensors"), "");
    fs.writeFileSync(path.join(sdDir, "hassaku.preview.jpeg"), "img");
    fs.writeFileSync(path.join(dataDir, "Models", "secret.preview.jpeg"), "secret");

    mockState.stabilityMatrixDir = dataDir;
    expect(resolvePreviewFilePath("checkpoint", "hassaku.safetensors")).toBe(
      path.join(sdDir, "hassaku.preview.jpeg"),
    );
    expect(resolvePreviewFilePath("checkpoint", "../secret.safetensors")).toBeNull();
    expect(resolvePreviewFilePath("checkpoint", "..\\secret.safetensors")).toBeNull();
    expect(resolvePreviewFilePath("checkpoint", "hassaku\0.safetensors")).toBeNull();

    mockState.stabilityMatrixEnabled = false;
    expect(resolvePreviewFilePath("checkpoint", "hassaku.safetensors")).toBeNull();
  });
});

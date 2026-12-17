import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { CustomModelInfo } from "@morpheflow/spec";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildRecommendedSettings,
  extractLocalSfwExamples,
  isSfwCivitaiImage,
} from "./civitaiAssist.ts";

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "morpheflow-civitai-test-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  vi.restoreAllMocks();
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("isSfwCivitaiImage", () => {
  it("accepts strictly SFW images across both flags with valid URL and prompt metadata", () => {
    expect(
      isSfwCivitaiImage({
        url: "https://example.com/a.jpg",
        nsfw: false,
        meta: { prompt: "1girl" },
      }),
    ).toBe(true);
    expect(
      isSfwCivitaiImage({
        url: "https://example.com/b.jpg",
        nsfw: "None",
        meta: { prompt: "cat" },
      }),
    ).toBe(true);
    expect(
      isSfwCivitaiImage({
        url: "https://example.com/c.jpg",
        nsfw: "None",
        nsfwLevel: 1,
        meta: { prompt: "fox" },
      }),
    ).toBe(true);
    expect(
      isSfwCivitaiImage({
        url: "https://example.com/pg.jpg",
        nsfwLevel: "PG",
        meta: { prompt: "landscape" },
      }),
    ).toBe(true);
  });

  it("rejects mixed contradictions, string nsfwLevel values, missing flags, and unsafe URLs", () => {
    expect(
      isSfwCivitaiImage({
        url: "https://example.com/d.jpg",
        nsfw: "Mature",
        nsfwLevel: 1,
        meta: { prompt: "test" },
      }),
    ).toBe(false);
    expect(
      isSfwCivitaiImage({
        url: "https://example.com/e.jpg",
        nsfw: false,
        nsfwLevel: "Mature",
        meta: { prompt: "test" },
      }),
    ).toBe(false);
    expect(
      isSfwCivitaiImage({
        url: "https://example.com/f.jpg",
        nsfw: true,
        nsfwLevel: 1,
        meta: { prompt: "test" },
      }),
    ).toBe(false);
    expect(
      isSfwCivitaiImage({
        url: "https://example.com/g.jpg",
        nsfw: "None",
        nsfwLevel: 2,
        meta: { prompt: "test" },
      }),
    ).toBe(false);
    expect(
      isSfwCivitaiImage({ url: "https://example.com/no-flag.jpg", meta: { prompt: "test" } }),
    ).toBe(false);
    expect(
      isSfwCivitaiImage({ url: "javascript:alert(1)", nsfw: false, meta: { prompt: "test" } }),
    ).toBe(false);
    expect(
      isSfwCivitaiImage({ url: "https://example.com/h.jpg", nsfw: false, meta: { prompt: "   " } }),
    ).toBe(false);
  });
});

describe("extractLocalSfwExamples", () => {
  it("extracts SFW examples from .json and .civitai.info sidecars without fabricating dimensions", () => {
    const dir = makeTempDir();
    const modelPath = path.join(dir, "demo.safetensors");
    fs.writeFileSync(modelPath, "");
    fs.writeFileSync(
      path.join(dir, "demo.json"),
      JSON.stringify({
        modelVersions: [
          {
            images: [
              {
                id: 10,
                url: "https://img/sfw.png",
                nsfw: "None",
                nsfwLevel: 1,
                width: 832,
                height: 1216,
                meta: {
                  prompt: "cozy cottage",
                  negativePrompt: "blurry",
                  sampler: "Euler a",
                  steps: 28,
                  cfgScale: 6.5,
                  seed: 42,
                },
              },
              {
                id: 11,
                url: "https://img/nsfw.png",
                nsfw: "Mature",
                nsfwLevel: 4,
                meta: { prompt: "blocked" },
              },
            ],
          },
        ],
      }),
    );
    fs.writeFileSync(
      path.join(dir, "demo.civitai.info"),
      JSON.stringify({
        images: [
          {
            id: 12,
            url: "https://img/nodims.png",
            nsfw: false,
            meta: { prompt: "forest cabin" },
          },
        ],
      }),
    );

    expect(extractLocalSfwExamples(modelPath)).toEqual([
      {
        id: "12",
        imageUrl: "https://img/nodims.png",
        width: 1024,
        height: 1024,
        prompt: "forest cabin",
        negativePrompt: "",
        sampler: null,
        steps: null,
        cfgScale: null,
        seed: null,
        size: null,
      },
      {
        id: "10",
        imageUrl: "https://img/sfw.png",
        width: 832,
        height: 1216,
        prompt: "cozy cottage",
        negativePrompt: "blurry",
        sampler: "Euler a",
        steps: 28,
        cfgScale: 6.5,
        seed: 42,
        size: "832x1216",
      },
    ]);
  });
});

describe("buildRecommendedSettings", () => {
  it("computes modal sampler/size, even/odd median steps/CFG, and trigger tips", () => {
    const model: CustomModelInfo = {
      fileName: "demo.safetensors",
      filePath: "/tmp/demo.safetensors",
      displayName: "Demo",
      versionName: "v1",
      modelFamily: "Illustrious",
      baseModelRaw: "Illustrious",
      kind: "checkpoint",
      civitaiModelId: 1,
      civitaiVersionId: 2,
      sha256: null,
      trainedWords: ["masterpiece", "anime"],
      tags: [],
      usageNotes: "CFG: 6\nUse Euler a with 25-30 steps\nKeep clip skip 2",
      previewUrl: null,
    };

    const settings = buildRecommendedSettings(model, [
      {
        id: "1",
        imageUrl: "https://img/1.png",
        width: 1024,
        height: 1024,
        prompt: "p1",
        negativePrompt: "",
        sampler: "Euler a",
        steps: 20,
        cfgScale: 5,
        seed: 1,
        size: "1024x1024",
      },
      {
        id: "2",
        imageUrl: "https://img/2.png",
        width: 832,
        height: 1216,
        prompt: "p2",
        negativePrompt: "",
        sampler: "Euler a",
        steps: 30,
        cfgScale: 7,
        seed: 2,
        size: "832x1216",
      },
    ]);

    expect(settings).toEqual({
      sampler: "Euler a",
      steps: 25,
      cfgScale: 6,
      resolution: "1024x1024",
      tips: [
        "Trigger words: masterpiece, anime",
        "CFG: 6",
        "Use Euler a with 25-30 steps",
        "Keep clip skip 2",
      ],
    });
  });
});

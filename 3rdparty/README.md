# 3rdparty — Optional Compatibility Adapters

This folder holds compatibility adapters for external 3D / AI managers and ecosystems.
Adapters are **off by default** and can be toggled on in **Settings → ComfyUI**.

## Adapters

| Folder              | Integrates with                                                | What it does                                                                                                                                                                                                                                                                                    |
| ------------------- | -------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `stability_matrix/` | [Stability Matrix](https://github.com/LykosAI/StabilityMatrix) | Locates your Stability Matrix `Data` folder across local drives/SSDs, configures its managed ComfyUI package, and scans `Data/Models` (`StableDiffusion`, `DiffusionModels`, `Lora`, `LyCORIS`) along with `.cm-info.json`, `.civitai.info`, and `.json` sidecars and local preview thumbnails. |

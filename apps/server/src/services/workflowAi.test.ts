import { describe, expect, it } from "vitest";
import { listAvailableRecipes, parseRecipeSignatures } from "./workflowAi.ts";

describe("listAvailableRecipes", () => {
  it("extracts all public recipes from morphe_recipes/__init__.py and hides private helpers", () => {
    const recipes = listAvailableRecipes();
    expect(recipes).toContain("hello_recipe()");
    expect(recipes.some((r) => r.startsWith("setup_scene("))).toBe(true);
    expect(recipes.some((r) => r.startsWith("palette_materials("))).toBe(true);
    expect(recipes.some((r) => r.startsWith("camera_preset("))).toBe(true);
    expect(recipes.some((r) => r.startsWith("light_rig("))).toBe(true);
    expect(recipes.some((r) => r.startsWith("apply_render_look("))).toBe(true);
    expect(recipes.some((r) => r.startsWith("_"))).toBe(false);
  });
});

describe("parseRecipeSignatures", () => {
  it("preserves multiline signatures with nested tuple defaults and string literals", () => {
    const src = `
def _helper(x: int) -> None:
    pass

def make_prop(
    location: tuple[float, float, float] = (0.0, 0.0, 0.0),
    label: str = "a)b",
) -> str:
    return label
`;
    expect(parseRecipeSignatures(src)).toEqual([
      'make_prop(location: tuple[float, float, float] = (0.0, 0.0, 0.0), label: str = "a)b",)',
    ]);
  });
});

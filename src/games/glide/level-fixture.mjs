import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { registerHooks } from "node:module";
import test from "node:test";
import { buildCourse } from "./course.ts";

// Node's type stripping requires explicit extensions for the game's relative imports.
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith(".") && !specifier.endsWith(".ts") && context.parentURL?.includes("/games/glide/")) {
      return next(specifier + ".ts", context);
    }
    return next(specifier, context);
  },
});
const { createWorld, disposeTree } = await import("./world.ts");
export { hooks };

export async function buildLevel(def) {
  const course = buildCourse(def.course);
  const glb = await readFile(new URL("../../../public" + def.models, import.meta.url));
  const { scene } = await new GLTFLoader().parseAsync(
    glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.length),
    "",
  );
  const world = createWorld(
    course,
    def.terrain.height,
    {
      slots(name) {
        const root = scene.children.find((node) => node.name === name);
        assert.ok(root, "Missing Blender asset " + name);
        const slots = [];
        root.traverse((node) => {
          if (node.isMesh) slots.push([node.material.name, node.geometry]);
        });
        assert.ok(slots.length > 0);
        return slots;
      },
    },
    def.sky.rim,
  );
  world.slice = async () => {};
  const runtime = await def.build(world);
  test.after(() => {
    disposeTree(world.group);
    scene.traverse((node) => {
      if (node.isMesh) node.material.dispose();
    });
  });
  return { world, course, runtime };
}

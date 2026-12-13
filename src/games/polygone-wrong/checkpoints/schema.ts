import { z } from "zod";
import { BIOMES, BUILDS, ENEMIES, ITEMS, RESOURCES, type GameState } from "../state";

/**
 * Validates saves read back from localStorage. `GameState` stays a plain type in `state.ts` (it's produced
 * in-process), so the annotation on `GameStateSchema` is what keeps the two in step: adding a field to
 * `GameState` fails to compile here until the schema learns it.
 */

/** Ids are checked against the live definition tables, so a removed build/item invalidates old saves. */
function keyOf<T extends object>(table: T) {
  return z.custom<Extract<keyof T, string>>((v) => typeof v === "string" && Object.hasOwn(table, v));
}

const Axial = z.object({ q: z.number(), r: z.number() });
const World = z.object({ x: z.number(), z: z.number() });
const ItemId = keyOf(ITEMS);
const MineId = z.templateLiteral(["mine-", z.number()]);
const SceneId = z.union([z.literal("overworld"), MineId]);

export const GameStateSchema: z.ZodType<GameState> = z.object({
  version: z.literal(1),
  rng: z.object({ seed: z.number(), state: z.number() }),
  nextId: z.number(),
  scene: SceneId,
  time: z.object({ day: z.number(), phase: z.enum(["day", "night"]), phaseTime: z.number() }),
  plots: z.record(
    z.string(),
    z.object({ coord: Axial, biome: keyOf(BIOMES), temp: z.number(), claimed: z.boolean() }),
  ),
  builds: z.record(
    z.string(),
    z.object({
      id: z.string(),
      type: keyOf(BUILDS),
      anchor: Axial,
      rotation: z.literal([0, 1, 2, 3, 4, 5]),
      hp: z.number(),
      ammo: z.number(),
      stored: z.number(),
      timer: z.number(),
      // Saves from before upgrades have no level.
      level: z.number().default(1),
    }),
  ),
  resources: z.record(
    z.string(),
    z.object({
      id: z.string(),
      type: keyOf(RESOURCES),
      scene: SceneId,
      cell: Axial,
      cooldown: z.number(),
      mine: MineId.nullable(),
    }),
  ),
  mines: z.record(MineId, z.object({ id: MineId, entrance: Axial, exit: Axial, generated: z.boolean() })),
  player: z.object({
    scene: SceneId,
    pos: World,
    facing: z.number(),
    health: z.number(),
    hunger: z.number(),
    inventory: z.record(z.string(), z.number()).refine((inv) => Object.keys(inv).every((k) => Object.hasOwn(ITEMS, k))),
    hotbar: z.array(ItemId.nullable()),
    selected: z.number(),
    tools: z.object({ axe: z.number(), pickaxe: z.number() }).default({ axe: 1, pickaxe: 1 }),
  }),
  enemies: z.record(
    z.string(),
    z.object({
      id: z.string(),
      type: keyOf(ENEMIES),
      pos: World,
      facing: z.number(),
      hp: z.number(),
      target: z.string().nullable(),
      mode: z.enum(["seek", "attack", "lunge", "flee", "fuse"]),
      timer: z.number(),
      cooldown: z.number().default(0),
      carrying: z.number(),
    }),
  ),
  // Defaulted so saves from before objectives still load.
  objectives: z
    .object({ done: z.array(z.string()), hints: z.array(z.string()), collapsed: z.boolean() })
    .default({ done: [], hints: [], collapsed: false }),
  // Defaulted so saves from before night threats still load.
  night: z
    .object({
      plan: z
        .object({
          day: z.number(),
          wave: z.number(),
          fronts: z.array(Axial),
          spawns: z.array(z.object({ type: keyOf(ENEMIES), cell: Axial })),
          nearPlayer: keyOf(ENEMIES).nullable(),
        })
        .nullable(),
      drops: z.record(
        z.string(),
        z.object({ id: z.string(), item: ItemId, amount: z.number(), pos: World, ttl: z.number() }),
      ),
    })
    .default({ plan: null, drops: {} }),
});

const CheckpointNodeSchema = z.object({
  id: z.string(),
  parentId: z.string().nullable(),
  day: z.number(),
  createdAt: z.number(),
  label: z.string(),
  state: GameStateSchema,
});

export const SaveSchema = z
  .object({
    tree: z.object({
      nodes: z.record(z.string(), CheckpointNodeSchema),
      rootId: z.string(),
      activeId: z.string(),
      nextId: z.number(),
    }),
    live: GameStateSchema,
    /** Set while the "Run lost" modal is up, so a refresh can't skip it. */
    lost: z.string().nullable(),
  })
  .refine((s) => s.tree.nodes[s.tree.rootId] !== undefined && s.tree.nodes[s.tree.activeId] !== undefined);

export type Save = z.infer<typeof SaveSchema>;

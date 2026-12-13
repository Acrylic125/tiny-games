import * as THREE from "three/webgpu";
import type { AssetName, Assets } from "../assets";
import { cellToWorld, key, plotCells, rotationYaw, type Axial } from "../hex";
import type { GameState, ResourceType } from "../state";
import { buildPlotGeometry, createBoardMaterial } from "./board";

/** Water has no model: the board draws it as part of the plot mesh. */
const DEPLETED: Record<Exclude<ResourceType, "water">, AssetName> = {
  tree: "tree-stump",
  shrub: "shrub",
  "mine-entrance": "mine-entrance",
  "stone-ore": "ore-depleted",
  "copper-ore": "ore-depleted",
  "iron-ore": "ore-depleted",
  pine: "tree-stump",
  boulder: "ore-depleted",
  "clay-deposit": "ore-depleted",
  "berry-bush": "berry-bush-picked",
  crag: "crag",
  reeds: "reeds",
  pillar: "pillar",
  chest: "chest",
  "chest-open": "chest-open",
};

/** Global cell keys of water resources in a plot. Water is placed with the plot and never changes. */
function waterCells(state: GameState, plot: Axial) {
  const cells = new Set(plotCells(plot).map(key));
  const water = new Set<string>();
  for (const r of Object.values(state.resources)) {
    if (r.type === "water" && r.scene === "overworld" && cells.has(key(r.cell))) water.add(key(r.cell));
  }
  return water;
}

/**
 * Mirrors `GameState` into the scene graph every frame, diffing by id: new entities get a mesh, missing ones
 * are removed, and everything is repositioned from state. Systems never create meshes for state entities;
 * they change state and the view follows. Use `objectFor(id)` to hang extra visuals (hp bars, highlights,
 * animation) on an entity's object; it is recreated if the entity disappears and comes back.
 */
export function createWorldView(scene: THREE.Scene, assets: Assets) {
  const root = new THREE.Group();
  root.name = "world-view";
  scene.add(root);
  const boardMaterial = createBoardMaterial();
  const tiles = new Map<string, { mesh: THREE.Mesh; signature: string }>();
  const entities = new Map<string, { object: THREE.Object3D; asset: AssetName }>();

  function syncTile(id: string, signature: string, build: () => THREE.BufferGeometry) {
    const existing = tiles.get(id);
    if (existing?.signature === signature) return;
    if (existing) {
      existing.mesh.geometry.dispose();
      existing.mesh.geometry = build();
      existing.signature = signature;
      return;
    }
    const mesh = new THREE.Mesh(build(), boardMaterial);
    mesh.receiveShadow = true;
    mesh.name = id;
    root.add(mesh);
    tiles.set(id, { mesh, signature });
  }

  function syncEntity(id: string, asset: AssetName, x: number, z: number, yaw: number) {
    let entry = entities.get(id);
    if (entry && entry.asset !== asset) {
      root.remove(entry.object);
      entry = undefined;
    }
    if (!entry) {
      const object = assets.create(asset);
      object.name = id;
      root.add(object);
      entry = { object, asset };
      entities.set(id, entry);
    }
    entry.object.position.set(x, 0, z);
    entry.object.rotation.y = yaw;
  }

  function syncCellEntity(id: string, asset: AssetName, cell: Axial) {
    const { x, z } = cellToWorld(cell);
    syncEntity(id, asset, x, z, 0);
  }

  return {
    root,
    objectFor(id: string) {
      return entities.get(id)?.object;
    },
    sync(state: GameState) {
      const liveTiles = new Set<string>();
      const live = new Set<string>();
      const scene = state.scene;

      if (scene === "overworld") {
        for (const [k, plot] of Object.entries(state.plots)) {
          const id = `plot:${k}`;
          liveTiles.add(id);
          syncTile(id, `${plot.biome}|${plot.claimed}`, () => buildPlotGeometry(plot.coord, plot.biome, plot.claimed, waterCells(state, plot.coord)));
        }
        for (const b of Object.values(state.builds)) {
          const { x, z } = cellToWorld(b.anchor);
          syncEntity(b.id, b.type, x, z, rotationYaw(b.rotation));
          live.add(b.id);
        }
        for (const e of Object.values(state.enemies)) {
          syncEntity(e.id, e.type, e.pos.x, e.pos.z, e.facing);
          live.add(e.id);
        }
      } else {
        if (assets.hasGlb("cave-floor")) {
          syncCellEntity(`floor:${scene}`, "cave-floor", { q: 0, r: 0 });
          live.add(`floor:${scene}`);
        } else {
          const id = `floor:${scene}`;
          liveTiles.add(id);
          syncTile(id, "mine", () => buildPlotGeometry({ q: 0, r: 0 }, "mine", true));
        }
        const mine = state.mines[scene];
        if (mine) {
          syncCellEntity(`exit:${scene}`, "mine-entrance", mine.exit);
          live.add(`exit:${scene}`);
        }
      }

      for (const r of Object.values(state.resources)) {
        if (r.scene !== scene || r.type === "water") continue;
        // Resources are permanent: a depleted one swaps to its spent model until it regrows.
        syncCellEntity(r.id, r.cooldown > 0 ? DEPLETED[r.type] : r.type, r.cell);
        live.add(r.id);
      }

      const p = state.player;
      if (p.scene === scene) {
        syncEntity("player", "player", p.pos.x, p.pos.z, p.facing);
        live.add("player");
      }

      for (const [id, entry] of entities) {
        if (live.has(id)) continue;
        root.remove(entry.object);
        entities.delete(id);
      }
      for (const [id, tile] of tiles) {
        if (liveTiles.has(id)) continue;
        root.remove(tile.mesh);
        tile.mesh.geometry.dispose();
        tiles.delete(id);
      }
    },
    dispose() {
      scene.remove(root);
      for (const tile of tiles.values()) tile.mesh.geometry.dispose();
      boardMaterial.dispose();
      tiles.clear();
      entities.clear();
    },
  };
}

export type WorldView = ReturnType<typeof createWorldView>;

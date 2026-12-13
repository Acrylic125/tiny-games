import * as THREE from "three/webgpu";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

/**
 * Every model the game shows. Each loads from `public/games/polygone-wrong/<name>.glb` when that file exists
 * and otherwise falls back to a primitive placeholder, so art can land one model at a time.
 *
 * GLB conventions (the placeholders follow them too):
 * - Y up, ground at y = 0, one unit = one cell circumradius (a cell is √3 ≈ 1.73 units across flat sides).
 * - Origin at the ground centre of the footprint's anchor cell; the view rotates models about it. Footprints at
 *   rotation 0: "1" is one cell; "(2,1)" is the anchor with two cells above it (−z); "(2,3,2)" is a radius-1 hex.
 * - Front faces +z. Units (player, enemies) are about 1 unit tall. Items (axe, wood…) lie on the ground.
 */
export const ASSET_NAMES = [
  "house",
  "turret",
  "wall",
  "carrot-farm",
  "tree",
  "shrub",
  "mine-entrance",
  "stone-ore",
  "copper-ore",
  "player",
  "goblin",
  "wolf",
  "dweller",
  "carrot",
  "tree-stump",
  "ore-depleted",
  "cave-floor",
  "axe",
  "pickaxe",
  "wood",
  "stone",
  "copper",
  // Upgrades & economy (docs/decisions/polygone-wrong.md, "Upgrades & economy").
  "spikes",
  "ballista",
  "workbench",
  // Terrain expansion (docs/decisions/polygone-wrong.md, "Terrain & biomes").
  "iron-ore",
  "pine",
  "boulder",
  "clay-deposit",
  "berry-bush",
  "berry-bush-picked",
  "crag",
  "reeds",
  "pillar",
  "chest",
  "chest-open",
  "berries",
  "clay",
  "iron",
  // Night threats (docs/decisions/polygone-wrong.md, "Night threats").
  "bat",
  "brute",
  "bomber",
  "spitter",
  "burrower",
  "shaman",
  "ogre",
] as const;

export type AssetName = (typeof ASSET_NAMES)[number];

const PALETTE = {
  cream: "#f6e7c8",
  roof: "#e0674f",
  wood: "#a8703f",
  darkWood: "#6e4526",
  stone: "#b7b0a6",
  darkStone: "#7d766e",
  leaf: "#6fbf4a",
  darkLeaf: "#4f9a3a",
  dryLeaf: "#9bae55",
  soil: "#8a5a36",
  carrot: "#f08a2c",
  copper: "#e38b4f",
  cave: "#2b2320",
  blue: "#4f8fd6",
  skin: "#f3c69b",
  goblin: "#7cc45a",
  wolf: "#9a9aa6",
  dweller: "#9a6bd1",
  eye: "#2a2a2a",
  berry: "#d9435e",
  snow: "#f4f8ff",
  clay: "#c98a64",
  iron: "#8e97b0",
  reed: "#8fae4a",
  gold: "#ffd75e",
};

type Colour = keyof typeof PALETTE;

function placeholders() {
  const materials = new Map<Colour, THREE.MeshStandardNodeMaterial>();
  const geometries: THREE.BufferGeometry[] = [];

  function mesh(geometry: THREE.BufferGeometry, colour: Colour, x = 0, y = 0, z = 0) {
    geometries.push(geometry);
    let material = materials.get(colour);
    if (!material) {
      material = new THREE.MeshStandardNodeMaterial({ color: PALETTE[colour], roughness: 0.85, flatShading: true });
      materials.set(colour, material);
    }
    const m = new THREE.Mesh(geometry, material);
    m.position.set(x, y, z);
    return m;
  }

  function group(...children: THREE.Object3D[]) {
    const g = new THREE.Group();
    g.add(...children);
    return g;
  }

  const roof = mesh(new THREE.ConeGeometry(2.2, 1.3, 4), "roof", 0, 2.15, 0);
  roof.rotation.y = Math.PI / 4;
  const barrel = mesh(new THREE.CylinderGeometry(0.09, 0.11, 0.6, 8), "darkWood", 0, 1.15, 0.35);
  barrel.rotation.x = Math.PI / 2;
  const carrotTop = (x: number, z: number) =>
    group(mesh(new THREE.ConeGeometry(0.1, 0.35, 5), "darkLeaf", x, 0.3, z), mesh(new THREE.SphereGeometry(0.09, 6, 4), "carrot", x, 0.16, z));
  const crystal = (x: number, z: number, s: number) => {
    const c = mesh(new THREE.OctahedronGeometry(0.22 * s), "copper", x, 0.35 * s, z);
    c.scale.y = 1.8;
    return c;
  };
  const ear = (side: number, colour: Colour, y: number) => {
    const e = mesh(new THREE.ConeGeometry(0.08, 0.25, 4), colour, side * 0.2, y, 0);
    e.rotation.z = -side * 1.1;
    return e;
  };
  const eye = (x: number, y: number, z: number) => mesh(new THREE.SphereGeometry(0.05, 6, 4), "eye", x, y, z);

  const builders: Record<AssetName, () => THREE.Object3D> = {
    house: () =>
      group(
        mesh(new THREE.BoxGeometry(2.6, 1.5, 2.4), "cream", 0, 0.75, 0),
        roof,
        mesh(new THREE.BoxGeometry(0.6, 0.95, 0.1), "darkWood", 0, 0.48, 1.22),
        mesh(new THREE.BoxGeometry(0.35, 0.8, 0.35), "stone", 0.7, 2.4, -0.4),
      ),
    turret: () =>
      group(
        mesh(new THREE.CylinderGeometry(0.62, 0.72, 0.4, 6), "darkStone", 0, 0.2, 0),
        mesh(new THREE.CylinderGeometry(0.4, 0.48, 0.6, 8), "stone", 0, 0.7, 0),
        mesh(new THREE.BoxGeometry(0.55, 0.35, 0.55), "wood", 0, 1.15, 0),
        barrel,
      ),
    wall: () => mesh(new THREE.CylinderGeometry(0.82, 0.86, 0.7, 6), "stone", 0, 0.35, 0),
    "carrot-farm": () => {
      // Built around the triangle's centroid, one unit above (−z) the anchor cell.
      const farm = group(
        mesh(new THREE.CylinderGeometry(1.35, 1.4, 0.16, 6), "soil", 0, 0.08, 0),
        carrotTop(-0.5, -0.3),
        carrotTop(0.5, -0.3),
        carrotTop(0, 0.45),
        carrotTop(0, -0.75),
        carrotTop(-0.75, 0.35),
        carrotTop(0.75, 0.35),
      );
      farm.position.z = -1;
      return group(farm);
    },
    tree: () =>
      group(
        mesh(new THREE.CylinderGeometry(0.13, 0.18, 0.7, 6), "wood", 0, 0.35, 0),
        mesh(new THREE.IcosahedronGeometry(0.65), "leaf", 0, 1.15, 0),
        mesh(new THREE.IcosahedronGeometry(0.42), "darkLeaf", 0.25, 1.65, 0.1),
      ),
    shrub: () => {
      const s = mesh(new THREE.DodecahedronGeometry(0.45), "dryLeaf", 0, 0.28, 0);
      s.scale.y = 0.7;
      return group(s, mesh(new THREE.DodecahedronGeometry(0.28), "darkLeaf", 0.3, 0.2, 0.15));
    },
    "mine-entrance": () => {
      const mound = mesh(new THREE.DodecahedronGeometry(0.95), "darkStone", 0, 0.15, -0.15);
      mound.scale.y = 0.75;
      return group(
        mound,
        mesh(new THREE.BoxGeometry(0.7, 0.75, 0.2), "cave", 0, 0.38, 0.62),
        mesh(new THREE.BoxGeometry(0.95, 0.12, 0.22), "wood", 0, 0.8, 0.66),
        mesh(new THREE.BoxGeometry(0.12, 0.8, 0.22), "wood", -0.42, 0.4, 0.66),
        mesh(new THREE.BoxGeometry(0.12, 0.8, 0.22), "wood", 0.42, 0.4, 0.66),
      );
    },
    "stone-ore": () =>
      group(
        mesh(new THREE.IcosahedronGeometry(0.5), "stone", 0, 0.3, 0),
        mesh(new THREE.IcosahedronGeometry(0.32), "darkStone", 0.35, 0.2, 0.2),
      ),
    "copper-ore": () =>
      group(mesh(new THREE.IcosahedronGeometry(0.48), "darkStone", 0, 0.28, 0), crystal(0.2, 0.25, 1), crystal(-0.25, 0.1, 0.8), crystal(0, -0.3, 0.9)),
    player: () =>
      group(
        mesh(new THREE.CapsuleGeometry(0.24, 0.35, 4, 8), "blue", 0, 0.42, 0),
        mesh(new THREE.SphereGeometry(0.2, 10, 8), "skin", 0, 0.92, 0),
        eye(-0.07, 0.95, 0.18),
        eye(0.07, 0.95, 0.18),
      ),
    goblin: () =>
      group(
        mesh(new THREE.CapsuleGeometry(0.2, 0.25, 4, 8), "goblin", 0, 0.33, 0),
        mesh(new THREE.SphereGeometry(0.19, 8, 6), "goblin", 0, 0.72, 0),
        ear(-1, "goblin", 0.75),
        ear(1, "goblin", 0.75),
        eye(-0.07, 0.75, 0.17),
        eye(0.07, 0.75, 0.17),
      ),
    wolf: () =>
      group(
        mesh(new THREE.BoxGeometry(0.4, 0.38, 0.85), "wolf", 0, 0.42, 0),
        mesh(new THREE.BoxGeometry(0.32, 0.3, 0.38), "wolf", 0, 0.62, 0.52),
        ear(-0.6, "wolf", 0.85),
        ear(0.6, "wolf", 0.85),
        eye(-0.08, 0.66, 0.72),
        eye(0.08, 0.66, 0.72),
      ),
    // Night threats: blobs in each enemy's colour until their GLBs build.
    bat: () => group(mesh(new THREE.SphereGeometry(0.18, 8, 6), "cave", 0, 0.9, 0), mesh(new THREE.BoxGeometry(0.8, 0.04, 0.25), "cave", 0, 0.92, 0)),
    brute: () => group(mesh(new THREE.BoxGeometry(0.7, 0.8, 0.5), "darkStone", 0, 0.5, 0), mesh(new THREE.SphereGeometry(0.2, 8, 6), "goblin", 0, 1.0, 0.1)),
    bomber: () => group(mesh(new THREE.SphereGeometry(0.3, 10, 8), "cave", 0, 0.35, 0), mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.2, 6), "carrot", 0, 0.72, 0)),
    spitter: () => group(mesh(new THREE.CapsuleGeometry(0.2, 0.3, 4, 8), "dryLeaf", 0, 0.4, 0), mesh(new THREE.ConeGeometry(0.1, 0.3, 6), "darkLeaf", 0, 0.75, 0.15)),
    burrower: () => group(mesh(new THREE.SphereGeometry(0.34, 10, 8), "soil", 0, 0.25, 0), mesh(new THREE.ConeGeometry(0.12, 0.3, 6), "stone", 0, 0.3, 0.38)),
    shaman: () => group(mesh(new THREE.ConeGeometry(0.3, 0.8, 6), "dweller", 0, 0.4, 0), mesh(new THREE.SphereGeometry(0.17, 8, 6), "goblin", 0, 0.9, 0)),
    ogre: () => group(mesh(new THREE.BoxGeometry(1.1, 1.3, 0.8), "goblin", 0, 0.8, 0), mesh(new THREE.SphereGeometry(0.35, 10, 8), "goblin", 0, 1.65, 0.1)),
    dweller: () =>
      group(
        mesh(new THREE.SphereGeometry(0.32, 10, 8), "dweller", 0, 0.34, 0),
        eye(-0.1, 0.42, 0.28),
        eye(0.1, 0.42, 0.28),
      ),
    carrot: () => {
      const root = mesh(new THREE.ConeGeometry(0.1, 0.4, 6), "carrot", 0, 0.2, 0);
      root.rotation.x = Math.PI;
      return group(root, mesh(new THREE.ConeGeometry(0.08, 0.2, 4), "darkLeaf", 0, 0.48, 0));
    },
    "tree-stump": () => mesh(new THREE.CylinderGeometry(0.22, 0.28, 0.3, 7), "wood", 0, 0.15, 0),
    "ore-depleted": () => {
      const rubble = mesh(new THREE.DodecahedronGeometry(0.4), "darkStone", 0, 0.05, 0);
      rubble.scale.y = 0.35;
      return rubble;
    },
    // No placeholder: without the GLB the view draws the mine floor as hex tiles.
    "cave-floor": () => new THREE.Group(),
    axe: () => mesh(new THREE.BoxGeometry(0.1, 0.6, 0.1), "wood", 0, 0.05, 0),
    pickaxe: () => mesh(new THREE.BoxGeometry(0.1, 0.6, 0.1), "darkWood", 0, 0.05, 0),
    wood: () => mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.5, 6), "wood", 0, 0.12, 0),
    // Upgrades & economy. `stakes` / `head` are animated by traps.ts / turret.ts.
    spikes: () => {
      const stakes = group(
        ...[0, 1, 2, 3, 4, 5].map((k) =>
          mesh(new THREE.ConeGeometry(0.1, 0.55, 5), "wood", Math.cos((k * Math.PI) / 3) * 0.45, 0.35, Math.sin((k * Math.PI) / 3) * 0.45),
        ),
      );
      stakes.name = "stakes";
      return group(mesh(new THREE.CylinderGeometry(0.8, 0.85, 0.12, 6), "soil", 0, 0.06, 0), stakes);
    },
    ballista: () => {
      const head = group(
        mesh(new THREE.BoxGeometry(0.2, 0.15, 1.1), "wood", 0, 0.85, 0.1),
        mesh(new THREE.BoxGeometry(1.2, 0.1, 0.12), "darkWood", 0, 0.88, 0.45),
      );
      head.name = "head";
      return group(mesh(new THREE.CylinderGeometry(0.6, 0.7, 0.5, 6), "darkWood", 0, 0.25, 0), head);
    },
    workbench: () =>
      group(
        mesh(new THREE.BoxGeometry(1.2, 0.12, 0.7), "wood", 0, 0.62, 0),
        mesh(new THREE.BoxGeometry(1.0, 0.56, 0.5), "darkWood", 0, 0.28, 0),
        mesh(new THREE.BoxGeometry(0.3, 0.2, 0.2), "darkStone", 0.3, 0.78, 0),
      ),
    stone: () => mesh(new THREE.DodecahedronGeometry(0.18), "stone", 0, 0.15, 0),
    copper: () => mesh(new THREE.OctahedronGeometry(0.16), "copper", 0, 0.16, 0),
    "iron-ore": () =>
      group(mesh(new THREE.IcosahedronGeometry(0.5), "darkStone", 0, 0.28, 0), mesh(new THREE.BoxGeometry(0.25, 0.25, 0.25), "iron", 0.2, 0.55, 0.1)),
    pine: () =>
      group(
        mesh(new THREE.CylinderGeometry(0.1, 0.14, 0.5, 6), "wood", 0, 0.25, 0),
        mesh(new THREE.ConeGeometry(0.6, 0.9, 7), "darkLeaf", 0, 0.85, 0),
        mesh(new THREE.ConeGeometry(0.42, 0.7, 7), "darkLeaf", 0, 1.35, 0),
        mesh(new THREE.ConeGeometry(0.18, 0.3, 7), "snow", 0, 1.68, 0),
      ),
    boulder: () => {
      const b = mesh(new THREE.DodecahedronGeometry(0.6), "stone", 0, 0.35, 0);
      b.scale.y = 0.75;
      return group(b, mesh(new THREE.DodecahedronGeometry(0.3), "darkStone", 0.45, 0.15, 0.2));
    },
    "clay-deposit": () => {
      const c = mesh(new THREE.DodecahedronGeometry(0.5), "clay", 0, 0.12, 0);
      c.scale.y = 0.4;
      return c;
    },
    "berry-bush": () =>
      group(mesh(new THREE.IcosahedronGeometry(0.5), "leaf", 0, 0.42, 0), mesh(new THREE.SphereGeometry(0.08, 6, 4), "berry", 0.3, 0.6, 0.3), mesh(new THREE.SphereGeometry(0.08, 6, 4), "berry", -0.25, 0.5, 0.35)),
    "berry-bush-picked": () => mesh(new THREE.IcosahedronGeometry(0.5), "leaf", 0, 0.42, 0),
    crag: () => {
      const c = mesh(new THREE.DodecahedronGeometry(0.6), "darkStone", 0, 0.8, 0);
      c.scale.set(0.9, 1.6, 0.9);
      return c;
    },
    reeds: () =>
      group(
        mesh(new THREE.ConeGeometry(0.05, 0.9, 4), "reed", 0, 0.45, 0),
        mesh(new THREE.ConeGeometry(0.05, 0.7, 4), "reed", 0.15, 0.35, 0.1),
        mesh(new THREE.ConeGeometry(0.05, 0.8, 4), "reed", -0.12, 0.4, -0.1),
      ),
    pillar: () => mesh(new THREE.CylinderGeometry(0.3, 0.35, 1.1, 8), "cream", 0, 0.55, 0),
    chest: () => group(mesh(new THREE.BoxGeometry(0.7, 0.45, 0.5), "wood", 0, 0.23, 0), mesh(new THREE.BoxGeometry(0.72, 0.12, 0.52), "gold", 0, 0.5, 0)),
    "chest-open": () => mesh(new THREE.BoxGeometry(0.7, 0.45, 0.5), "darkWood", 0, 0.23, 0),
    berries: () => mesh(new THREE.SphereGeometry(0.12, 8, 6), "berry", 0, 0.12, 0),
    clay: () => mesh(new THREE.BoxGeometry(0.3, 0.15, 0.2), "clay", 0, 0.08, 0),
    iron: () => mesh(new THREE.BoxGeometry(0.35, 0.12, 0.18), "iron", 0, 0.06, 0),
  };

  const prototypes = new Map<AssetName, THREE.Object3D>();
  for (const name of ASSET_NAMES) prototypes.set(name, builders[name]());
  return {
    prototypes,
    dispose() {
      for (const g of geometries) g.dispose();
      for (const m of materials.values()) m.dispose();
    },
  };
}

function disposeTree(root: THREE.Object3D) {
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    o.geometry.dispose();
    const materials: THREE.Material[] = Array.isArray(o.material) ? o.material : [o.material];
    for (const m of materials) {
      for (const value of Object.values(m)) if (value instanceof THREE.Texture) value.dispose();
      m.dispose();
    }
  });
}

export async function loadAssets() {
  const loader = new GLTFLoader();
  const fallback = placeholders();
  const loaded = new Map<AssetName, THREE.Object3D>();
  await Promise.all(
    ASSET_NAMES.map(async (name) => {
      try {
        const gltf = await loader.loadAsync(`/games/polygone-wrong/${name}.glb`);
        loaded.set(name, gltf.scene);
      } catch {
        // A missing GLB is expected until the art lands; the placeholder stays.
      }
    }),
  );
  for (const root of [...loaded.values(), ...fallback.prototypes.values()]) {
    root.traverse((o) => {
      o.castShadow = true;
      o.receiveShadow = true;
    });
  }

  return {
    /** Whether `name` came from a GLB rather than a placeholder. */
    hasGlb(name: AssetName) {
      return loaded.has(name);
    },
    /** A new instance. Geometry and materials are shared, so never dispose what this returns. */
    create(name: AssetName) {
      const proto = loaded.get(name) ?? fallback.prototypes.get(name);
      if (!proto) throw new Error(`polygone-wrong: unknown asset "${name}"`);
      return proto.clone();
    },
    dispose() {
      for (const root of loaded.values()) disposeTree(root);
      fallback.dispose();
    },
  };
}

export type Assets = Awaited<ReturnType<typeof loadAssets>>;

import { levels } from "./levels";
import { computeTerrainData } from "./terrain-data";

export type TerrainRequest = { levelId: string; path: Float32Array };
export type TerrainResponse =
  | { kind: "progress"; fraction: number }
  | { kind: "done"; data: ReturnType<typeof computeTerrainData> }
  | { kind: "error"; message: string };

// Level defs hold terrain as functions, which can't be posted, so the worker imports the registry and
// looks the level up by id.
addEventListener("message", (event: MessageEvent<TerrainRequest>) => {
  const reply = (message: TerrainResponse, transfer: Transferable[] = []) => postMessage(message, { transfer });
  try {
    const def = levels.find((l) => l.id === event.data.levelId);
    if (!def) throw new Error(`glide: unknown level "${event.data.levelId}"`);
    const data = computeTerrainData(def.terrain, event.data.path, (fraction) => reply({ kind: "progress", fraction }));
    const transfer: Transferable[] = [data.heights.buffer];
    for (const t of data.tiles) transfer.push(t.position.buffer, t.normal.buffer, t.color.buffer);
    if (data.water) transfer.push(data.water.buffer);
    reply({ kind: "done", data }, transfer);
  } catch (err) {
    reply({ kind: "error", message: err instanceof Error ? err.message : String(err) });
  }
});

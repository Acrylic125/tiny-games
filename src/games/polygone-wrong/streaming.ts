import type { SystemFactory } from "./context";
import { key, worldToPlot } from "./hex";
import { ensurePlotsAround } from "./worldgen";

/** Lazily generates plots within one plot of the player while they are in the overworld. */
export const createPlotStreaming: SystemFactory = (ctx) => {
  let lastPlot = "";
  const off = ctx.events.on("state:replaced", () => {
    lastPlot = "";
  });
  return {
    update() {
      const { player } = ctx.state;
      if (player.scene !== "overworld") return;
      const plot = worldToPlot(player.pos.x, player.pos.z);
      if (key(plot) === lastPlot) return;
      lastPlot = key(plot);
      for (const k of ensurePlotsAround(ctx.state, plot)) ctx.events.emit("plot:generated", { key: k });
    },
    dispose: off,
  };
};

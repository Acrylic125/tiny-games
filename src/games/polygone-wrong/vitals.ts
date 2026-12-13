import { removeItem } from "./inventory";
import { ITEMS, PLAYER, type PlayerState } from "./state";

/**
 * Hunger drains per cell walked. Once it is empty, the rest of the walk costs health instead, so a step that
 * crosses zero is split rather than charged twice or not at all.
 */
export function walk(player: PlayerState, cells: number) {
  const hungerCost = cells * PLAYER.hungerPerCell;
  if (player.hunger >= hungerCost) {
    player.hunger -= hungerCost;
    return;
  }
  const starvedCells = (hungerCost - player.hunger) / PLAYER.hungerPerCell;
  player.hunger = 0;
  player.health = Math.max(0, player.health - starvedCells * PLAYER.starveDamagePerCell);
}

/** Eats one carrot: refills hunger, and whatever doesn't fit heals. Returns false without a carrot. */
export function eat(player: PlayerState) {
  if (!removeItem(player, "carrot")) return false;
  const hunger = player.hunger + ITEMS.carrot.food;
  player.hunger = Math.min(PLAYER.maxHunger, hunger);
  player.health = Math.min(PLAYER.maxHealth, player.health + Math.max(0, hunger - PLAYER.maxHunger));
  return true;
}

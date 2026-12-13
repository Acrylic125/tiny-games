import type { Cost, ItemId, PlayerState } from "./state";

/** Inventory helpers shared by gathering, building, eating and enemies. The hotbar references items held here. */

export function count(player: PlayerState, item: ItemId) {
  return player.inventory[item] ?? 0;
}

export function addItem(player: PlayerState, item: ItemId, amount = 1) {
  player.inventory[item] = count(player, item) + amount;
  // Newly acquired items drop into the first free hotbar slot so they're usable without opening the backpack.
  if (!player.hotbar.includes(item)) {
    const free = player.hotbar.indexOf(null);
    if (free !== -1) player.hotbar[free] = item;
  }
}

/** Returns false (and changes nothing) when there isn't enough. */
export function removeItem(player: PlayerState, item: ItemId, amount = 1) {
  const have = count(player, item);
  if (have < amount) return false;
  if (have === amount) {
    delete player.inventory[item];
    const slot = player.hotbar.indexOf(item);
    if (slot !== -1) player.hotbar[slot] = null;
  } else {
    player.inventory[item] = have - amount;
  }
  return true;
}

export function canAfford(player: PlayerState, cost: Cost) {
  return Object.entries(cost).every(([item, n]) => count(player, item as ItemId) >= n);
}

/** Returns false (and changes nothing) when unaffordable. */
export function pay(player: PlayerState, cost: Cost) {
  if (!canAfford(player, cost)) return false;
  for (const [item, n] of Object.entries(cost)) removeItem(player, item as ItemId, n);
  return true;
}

/** Puts `item` in hotbar `slot`, clearing any other slot that held it so each item appears once. */
export function assignHotbar(player: PlayerState, item: ItemId, slot: number) {
  const previous = player.hotbar.indexOf(item);
  if (previous !== -1) player.hotbar[previous] = null;
  player.hotbar[slot] = item;
}

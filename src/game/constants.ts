import type { Coord, PlayerId, ShipClass, ShipLength, ShipSlot, ShipStats } from "./types";

export const GRID_SIZE = 12;

export const SHIP_STATS: Record<ShipClass, ShipStats> = {
  scout: { hp: 3, move: 5, vision: 3, fireRange: 3, damage: 1 },
  cruiser: { hp: 4, move: 3, vision: 4, fireRange: 4, damage: 1 },
  battleship: { hp: 5, move: 4, vision: 3, fireRange: 3, damage: 2 },
};

export const SHIP_LENGTH: Record<ShipClass, ShipLength> = {
  scout: 1,
  cruiser: 2,
  battleship: 3,
};

export const SHIP_CLASSES: ShipClass[] = ["scout", "cruiser", "battleship"];

export interface FleetSlot {
  slot: ShipSlot;
  class: ShipClass;
  name: string;
}

export const FLEET_ROSTER: FleetSlot[] = [
  { slot: "scout1", class: "scout", name: "Scout 1" },
  { slot: "scout2", class: "scout", name: "Scout 2" },
  { slot: "cruiser", class: "cruiser", name: "Cruiser" },
  { slot: "battleship", class: "battleship", name: "Battleship" },
];


export const DIRS_8: Coord[] = [
  { x: 1, y: 0 },
  { x: -1, y: 0 },
  { x: 0, y: 1 },
  { x: 0, y: -1 },
  { x: 1, y: 1 },
  { x: 1, y: -1 },
  { x: -1, y: 1 },
  { x: -1, y: -1 },
];

export const PLAYER_NAMES: [string, string] = ["Azure Fleet", "Crimson Fleet"];

export function otherPlayer(player: PlayerId): PlayerId {
  return player === 0 ? 1 : 0;
}

export function shipId(owner: PlayerId, slot: ShipSlot): string {
  return `p${owner}-${slot}`;
}

import type { Coord, Heading, PlayerId, ShipClass, ShipLength, ShipSlot, ShipStats } from "./types";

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

export const HOME_BASES: [Coord, Coord] = [
  { x: 6, y: 11 },
  { x: 5, y: 0 },
];

export interface StartingPose {
  bow: Coord;
  heading: Heading;
}

/** Azure faces north from the south edge; Crimson is the 180° rotation. */
export const STARTING_FLEET: Record<PlayerId, Record<ShipSlot, StartingPose>> = {
  0: {
    scout1: { bow: { x: 2, y: 11 }, heading: "N" },
    scout2: { bow: { x: 4, y: 11 }, heading: "N" },
    cruiser: { bow: { x: 5, y: 10 }, heading: "N" },
    battleship: { bow: { x: 10, y: 8 }, heading: "N" },
  },
  1: {
    scout1: { bow: { x: 9, y: 0 }, heading: "S" },
    scout2: { bow: { x: 7, y: 0 }, heading: "S" },
    cruiser: { bow: { x: 6, y: 1 }, heading: "S" },
    battleship: { bow: { x: 1, y: 3 }, heading: "S" },
  },
};

/**
 * 12×12 sea with island clusters that split the chart into left, center,
 * and right flanking lanes. The layout is 180-degree rotationally symmetric.
 */
export const MAP_ROWS: string[] = [
  "............",
  "............",
  "...##..##...",
  "...#....#...",
  "............",
  "..##....##..",
  "..##....##..",
  "............",
  "...#....#...",
  "...##..##...",
  "............",
  "............",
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

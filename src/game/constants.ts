import type { Coord, PlayerId, ShipClass, ShipStats } from "./types";

export const GRID_SIZE = 12;

export const SHIP_STATS: Record<ShipClass, ShipStats> = {
  scout: { hp: 4, move: 4, vision: 3, fireRange: 3, damage: 1 },
  cruiser: { hp: 3, move: 2, vision: 2, fireRange: 4, damage: 1 },
  battleship: { hp: 4, move: 1, vision: 2, fireRange: 5, damage: 2 },
};

export const SHIP_CLASSES: ShipClass[] = ["scout", "cruiser", "battleship"];

export const HOME_BASES: [Coord, Coord] = [
  { x: 6, y: 11 },
  { x: 5, y: 0 },
];

export const STARTING_POSITIONS: Record<PlayerId, Record<ShipClass, Coord>> = {
  0: {
    scout: { x: 2, y: 11 },
    cruiser: { x: 5, y: 11 },
    battleship: { x: 9, y: 11 },
  },
  1: {
    scout: { x: 9, y: 0 },
    cruiser: { x: 6, y: 0 },
    battleship: { x: 2, y: 0 },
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

export function shipId(owner: PlayerId, shipClass: ShipClass): string {
  return `p${owner}-${shipClass}`;
}

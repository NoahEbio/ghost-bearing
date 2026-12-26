import type { Coord, Heading, PlayerId, ShipClass, ShipLength, ShipStats } from "./types";

export const GRID_SIZE = 12;

export const SHIP_STATS: Record<ShipClass, ShipStats> = {
  scout: { hp: 5, move: 4, vision: 3, fireRange: 3, damage: 1 },
  cruiser: { hp: 4, move: 3, vision: 3, fireRange: 4, damage: 1 },
  battleship: { hp: 5, move: 2, vision: 2, fireRange: 5, damage: 2 },
};

export const SHIP_LENGTH: Record<ShipClass, ShipLength> = {
  scout: 1,
  cruiser: 2,
  battleship: 3,
};

export const SHIP_CLASSES: ShipClass[] = ["scout", "cruiser", "battleship"];

export const HOME_BASES: [Coord, Coord] = [
  { x: 6, y: 11 },
  { x: 5, y: 0 },
];

export interface StartingPose {
  bow: Coord;
  heading: Heading;
}

/** Azure faces north from the south edge; Crimson is the 180° rotation. */
export const STARTING_FLEET: Record<PlayerId, Record<ShipClass, StartingPose>> = {
  0: {
    scout: { bow: { x: 2, y: 11 }, heading: "N" },
    cruiser: { bow: { x: 5, y: 10 }, heading: "N" },
    battleship: { bow: { x: 9, y: 9 }, heading: "N" },
  },
  1: {
    scout: { bow: { x: 9, y: 0 }, heading: "S" },
    cruiser: { bow: { x: 6, y: 1 }, heading: "S" },
    battleship: { bow: { x: 2, y: 2 }, heading: "S" },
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

import { inBounds, sameCoord } from "./geometry";
import type { Coord, Heading, Ship } from "./types";

export const HEADINGS: Heading[] = ["N", "E", "S", "W"];

export const HEADING_DELTA: Record<Heading, Coord> = {
  N: { x: 0, y: -1 },
  E: { x: 1, y: 0 },
  S: { x: 0, y: 1 },
  W: { x: -1, y: 0 },
};

export const HEADING_DEGREES: Record<Heading, number> = {
  N: 0,
  E: 90,
  S: 180,
  W: 270,
};

export type HullPose = Pick<Ship, "bow" | "heading" | "length">;

/** Bow is the front tile; trailing hull tiles extend opposite the heading. */
export function getShipCells(ship: HullPose): Coord[] {
  const delta = HEADING_DELTA[ship.heading];
  const cells: Coord[] = [];
  for (let i = 0; i < ship.length; i++) {
    cells.push({
      x: ship.bow.x - delta.x * i,
      y: ship.bow.y - delta.y * i,
    });
  }
  return cells;
}

export function shipOccupies(ship: HullPose, coord: Coord): boolean {
  return getShipCells(ship).some((cell) => sameCoord(cell, coord));
}

export function pivotIndex(length: number): number {
  return Math.floor((length - 1) / 2);
}

export function pivotCell(ship: HullPose): Coord {
  return getShipCells(ship)[pivotIndex(ship.length)] ?? ship.bow;
}

export function rotateHeading(heading: Heading, direction: "left" | "right"): Heading {
  const index = HEADINGS.indexOf(heading);
  if (direction === "right") return HEADINGS[(index + 1) % 4];
  return HEADINGS[(index + 3) % 4];
}

export function headingFromStep(from: Coord, to: Coord): Heading | null {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  if (dx === 0 && dy === -1) return "N";
  if (dx === 1 && dy === 0) return "E";
  if (dx === 0 && dy === 1) return "S";
  if (dx === -1 && dy === 0) return "W";
  return null;
}

export function stepCoord(coord: Coord, heading: Heading, steps = 1): Coord {
  const delta = HEADING_DELTA[heading];
  return { x: coord.x + delta.x * steps, y: coord.y + delta.y * steps };
}

/** Rotate 90° around the pivot tile. Length 2 pivots on the bow; length 3 on the middle tile. */
export function rotatedPose(ship: HullPose, direction: "left" | "right"): HullPose {
  const heading = rotateHeading(ship.heading, direction);
  const pivot = pivotCell(ship);
  const delta = HEADING_DELTA[heading];
  const index = pivotIndex(ship.length);
  return {
    bow: { x: pivot.x + delta.x * index, y: pivot.y + delta.y * index },
    heading,
    length: ship.length,
  };
}

export function hullInBounds(ship: HullPose): boolean {
  return getShipCells(ship).every((cell) => inBounds(cell));
}

export function closestHullTile(ship: HullPose, target: Coord): Coord {
  let best = ship.bow;
  let bestDist = Number.POSITIVE_INFINITY;
  for (const cell of getShipCells(ship)) {
    const dist = Math.max(Math.abs(cell.x - target.x), Math.abs(cell.y - target.y));
    if (dist < bestDist) {
      bestDist = dist;
      best = cell;
    }
  }
  return best;
}

export function hullDistance(ship: HullPose, target: Coord): number {
  return Math.max(
    0,
    Math.min(
      ...getShipCells(ship).map((cell) =>
        Math.max(Math.abs(cell.x - target.x), Math.abs(cell.y - target.y)),
      ),
    ),
  );
}

export function shipsHullDistance(a: HullPose, b: HullPose): number {
  let best = Number.POSITIVE_INFINITY;
  for (const cell of getShipCells(a)) {
    best = Math.min(best, hullDistance(b, cell));
  }
  return best;
}

export function hullBounds(ship: HullPose): { minX: number; minY: number; maxX: number; maxY: number } {
  const cells = getShipCells(ship);
  return {
    minX: Math.min(...cells.map((c) => c.x)),
    minY: Math.min(...cells.map((c) => c.y)),
    maxX: Math.max(...cells.map((c) => c.x)),
    maxY: Math.max(...cells.map((c) => c.y)),
  };
}

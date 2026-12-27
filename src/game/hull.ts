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

/** Default pivot: cruisers prefer the stern, battleships prefer the center. */
export function pivotIndex(length: number): number {
  if (length >= 3) return Math.floor((length - 1) / 2);
  if (length === 2) return 1;
  return 0;
}

export function pivotCandidates(length: number): number[] {
  if (length <= 1) return [0];
  const preferred = pivotIndex(length);
  const rest = Array.from({ length }, (_, index) => index).filter((index) => index !== preferred);
  return [preferred, ...rest];
}

export function isValidPivotIndex(length: number, index: number): boolean {
  return Number.isInteger(index) && index >= 0 && index < length;
}

export function pivotLabel(length: number, index: number): "Bow" | "Mid" | "Stern" {
  if (index <= 0) return "Bow";
  if (index >= length - 1) return "Stern";
  return "Mid";
}

export function hullIndexAt(ship: HullPose, coord: Coord): number {
  return getShipCells(ship).findIndex((cell) => sameCoord(cell, coord));
}

export function sternCell(ship: HullPose): Coord {
  return getShipCells(ship)[Math.max(0, ship.length - 1)] ?? ship.bow;
}

export interface SailPlan {
  bow: Coord;
  heading: Heading;
  steps: number;
  dir: 1 | -1;
  landing: Coord;
}

function alignedSteps(from: Coord, to: Coord, heading: Heading, sign: 1 | -1): number | null {
  const delta = HEADING_DELTA[heading];
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  if (dx === 0 && dy === 0) return null;
  if (delta.x !== 0 && dy !== 0) return null;
  if (delta.y !== 0 && dx !== 0) return null;
  const steps = Math.max(Math.abs(dx), Math.abs(dy));
  if (dx !== delta.x * sign * steps || dy !== delta.y * sign * steps) return null;
  return steps;
}

/**
 * Multi-tile sail: a tile ahead of the bow lands the bow there; a tile behind
 * the stern lands the stern there. Orientation stays the same.
 */
export function planSail(ship: HullPose, to: Coord, move: number): SailPlan | null {
  if (ship.length <= 1) return null;
  const forward = alignedSteps(ship.bow, to, ship.heading, 1);
  if (forward !== null && forward >= 1 && forward <= move) {
    return { bow: { ...to }, heading: ship.heading, steps: forward, dir: 1, landing: { ...to } };
  }
  const backward = alignedSteps(sternCell(ship), to, ship.heading, -1);
  if (backward !== null && backward >= 1 && backward <= move) {
    return {
      bow: stepCoord(ship.bow, ship.heading, -backward),
      heading: ship.heading,
      steps: backward,
      dir: -1,
      landing: { ...to },
    };
  }
  return null;
}

export function pivotCell(ship: HullPose, index = pivotIndex(ship.length)): Coord {
  return getShipCells(ship)[index] ?? ship.bow;
}

export function hullCenter(ship: HullPose): { x: number; y: number } {
  const cells = getShipCells(ship);
  const count = Math.max(1, cells.length);
  return {
    x: cells.reduce((sum, cell) => sum + cell.x, 0) / count,
    y: cells.reduce((sum, cell) => sum + cell.y, 0) / count,
  };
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

/** Rotate 90° around one hull tile. The pivot tile stays put. */
export function poseAroundPivot(ship: HullPose, direction: "left" | "right", index: number): HullPose {
  const heading = rotateHeading(ship.heading, direction);
  const pivot = pivotCell(ship, index);
  const delta = HEADING_DELTA[heading];
  return {
    bow: { x: pivot.x + delta.x * index, y: pivot.y + delta.y * index },
    heading,
    length: ship.length,
  };
}

/** Preferred pivot with no occupancy check. Cruisers use the stern. */
export function rotatedPose(ship: HullPose, direction: "left" | "right"): HullPose {
  return poseAroundPivot(ship, direction, pivotIndex(ship.length));
}

export interface RotationChoice {
  pose: HullPose;
  pivotIndex: number;
  pivot: Coord;
}

/**
 * Pick a legal 90° turn. An explicit pivotIndex uses only that hull tile.
 * Otherwise cruisers try the stern then the bow, and battleships try the
 * center first, then bow or stern if the center swing is blocked.
 */
export function chooseRotation(
  ship: HullPose,
  direction: "left" | "right",
  fits: (pose: HullPose) => boolean,
  pivotIndexChoice?: number,
): RotationChoice | null {
  const indexes =
    pivotIndexChoice === undefined
      ? pivotCandidates(ship.length)
      : isValidPivotIndex(ship.length, pivotIndexChoice)
        ? [pivotIndexChoice]
        : [];
  for (const index of indexes) {
    const pose = poseAroundPivot(ship, direction, index);
    if (!fits(pose)) continue;
    return { pose, pivotIndex: index, pivot: pivotCell(ship, index) };
  }
  return null;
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

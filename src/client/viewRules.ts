import {
  chooseRotation,
  getShipCells,
  hullDistance,
  planSail,
  shipOccupies,
  sternCell,
  stepCoord,
} from "../game/hull";
import type { RotationChoice } from "../game/hull";
import type { Coord, PlayerView, PublicShip, TurnDirection } from "../game/types";

const CARDINAL: Coord[] = [
  { x: 0, y: -1 },
  { x: 1, y: 0 },
  { x: 0, y: 1 },
  { x: -1, y: 0 },
];

export function ownShips(view: PlayerView): PublicShip[] {
  return view.ships.filter((s) => s.owner === view.you);
}

export function shipAtView(view: PlayerView, x: number, y: number): PublicShip | undefined {
  return view.ships.find((s) => shipOccupies(s, { x, y }));
}

function occupied(view: PlayerView, x: number, y: number, ignoreId: string): boolean {
  return view.ships.some((s) => s.id !== ignoreId && shipOccupies(s, { x, y }));
}

function inBounds(view: PlayerView, c: Coord): boolean {
  return c.x >= 0 && c.y >= 0 && c.y < view.grid.length && c.x < view.grid[0].length;
}

function hullFits(view: PlayerView, ship: PublicShip, bow: Coord, heading: PublicShip["heading"]): boolean {
  for (const cell of getShipCells({ bow, heading, length: ship.length })) {
    if (!inBounds(view, cell)) return false;
    if (view.grid[cell.y][cell.x] === "island") return false;
    if (occupied(view, cell.x, cell.y, ship.id)) return false;
  }
  return true;
}

export function reachableFromView(view: PlayerView, ship: PublicShip): Coord[] {
  if (ship.length === 1) {
    const visited = new Set<string>([`${ship.bow.x},${ship.bow.y}`]);
    const queue: Array<{ c: Coord; dist: number }> = [{ c: { ...ship.bow }, dist: 0 }];
    const reachable: Coord[] = [];
    while (queue.length > 0) {
      const current = queue.shift();
      if (!current) break;
      if (current.dist >= ship.move) continue;
      for (const delta of CARDINAL) {
        const next = { x: current.c.x + delta.x, y: current.c.y + delta.y };
        const key = `${next.x},${next.y}`;
        if (visited.has(key)) continue;
        if (!inBounds(view, next)) continue;
        if (view.grid[next.y][next.x] === "island") continue;
        if (occupied(view, next.x, next.y, ship.id)) continue;
        visited.add(key);
        reachable.push(next);
        queue.push({ c: next, dist: current.dist + 1 });
      }
    }
    return reachable;
  }

  const reachable: Coord[] = [];
  for (const dir of [1, -1] as const) {
    for (let steps = 1; steps <= ship.move; steps++) {
      const to =
        dir === 1 ? stepCoord(ship.bow, ship.heading, steps) : stepCoord(sternCell(ship), ship.heading, -steps);
      const plan = planSail(ship, to, ship.move);
      if (!plan) break;
      let bow = { ...ship.bow };
      let blocked = false;
      for (let i = 0; i < plan.steps; i++) {
        bow = stepCoord(bow, ship.heading, plan.dir);
        if (!hullFits(view, ship, bow, ship.heading)) {
          blocked = true;
          break;
        }
      }
      if (blocked) break;
      reachable.push(to);
    }
  }
  return reachable;
}

export function sailPreviewFromView(view: PlayerView, ship: PublicShip, to: Coord): PublicShip | null {
  if (ship.length === 1) {
    if (!reachableFromView(view, ship).some((cell) => cell.x === to.x && cell.y === to.y)) return null;
    return { ...ship, bow: { ...to } };
  }
  const plan = planSail(ship, to, ship.move);
  if (!plan) return null;
  if (!reachableFromView(view, ship).some((cell) => cell.x === to.x && cell.y === to.y)) return null;
  return { ...ship, bow: { ...plan.bow }, heading: plan.heading };
}

export function rotationFromView(
  view: PlayerView,
  ship: PublicShip,
  direction: TurnDirection,
  pivotIndexChoice?: number,
): RotationChoice | null {
  if (ship.length === 1) return null;
  return chooseRotation(ship, direction, (pose) => hullFits(view, ship, pose.bow, pose.heading), pivotIndexChoice);
}

export function canRotateFromView(
  view: PlayerView,
  ship: PublicShip,
  direction: TurnDirection,
  pivotIndexChoice?: number,
): boolean {
  return rotationFromView(view, ship, direction, pivotIndexChoice) !== null;
}

export function defaultPivotFromView(view: PlayerView, ship: PublicShip): number {
  if (ship.length <= 1) return 0;
  const preferred = ship.length === 2 ? 1 : 1;
  if (
    canRotateFromView(view, ship, "left", preferred) ||
    canRotateFromView(view, ship, "right", preferred)
  ) {
    return preferred;
  }
  for (let index = 0; index < ship.length; index++) {
    if (canRotateFromView(view, ship, "left", index) || canRotateFromView(view, ship, "right", index)) {
      return index;
    }
  }
  return preferred;
}

export function fireableFromView(view: PlayerView, ship: PublicShip): Coord[] {
  const tiles: Coord[] = [];
  for (let y = 0; y < view.grid.length; y++) {
    for (let x = 0; x < view.grid[y].length; x++) {
      const target = { x, y };
      if (shipOccupies(ship, target)) continue;
      if (hullDistance(ship, target) > ship.fireRange) continue;
      const occupant = shipAtView(view, x, y);
      if (occupant && occupant.owner === view.you) continue;
      tiles.push(target);
    }
  }
  return tiles;
}

export function canFireNow(view: PlayerView): boolean {
  if (view.actionsUsed.fired) return false;
  if (!view.firstTurnFireAllowed && view.turn === 1) return false;
  return view.activePlayer === view.you && view.winner === null;
}

export function fleetHasFireTarget(view: PlayerView): boolean {
  if (!canFireNow(view)) return false;
  return ownShips(view).some((ship) => fireableFromView(view, ship).length > 0);
}

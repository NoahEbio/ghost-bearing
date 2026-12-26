import { chooseRotation, getShipCells, hullDistance, shipOccupies } from "../game/hull";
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
  const delta = {
    N: { x: 0, y: -1 },
    E: { x: 1, y: 0 },
    S: { x: 0, y: 1 },
    W: { x: -1, y: 0 },
  }[ship.heading];
  for (const dir of [1, -1]) {
    for (let steps = 1; steps <= ship.move; steps++) {
      const to = { x: ship.bow.x + delta.x * dir * steps, y: ship.bow.y + delta.y * dir * steps };
      let bow = { ...ship.bow };
      let blocked = false;
      for (let i = 0; i < steps; i++) {
        bow = { x: bow.x + delta.x * dir, y: bow.y + delta.y * dir };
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

export function rotationFromView(
  view: PlayerView,
  ship: PublicShip,
  direction: TurnDirection,
): RotationChoice | null {
  if (ship.length === 1) return null;
  return chooseRotation(ship, direction, (pose) => hullFits(view, ship, pose.bow, pose.heading));
}

export function canRotateFromView(view: PlayerView, ship: PublicShip, direction: TurnDirection): boolean {
  return rotationFromView(view, ship, direction) !== null;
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

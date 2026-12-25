import { chebyshev, neighbors8 } from "../game/geometry";
import type { Coord, PlayerView, PublicShip } from "../game/types";

export function ownShips(view: PlayerView): PublicShip[] {
  return view.ships.filter((s) => s.owner === view.you);
}

export function shipAtView(view: PlayerView, x: number, y: number): PublicShip | undefined {
  return view.ships.find((s) => s.x === x && s.y === y);
}

export function reachableFromView(view: PlayerView, ship: PublicShip): Coord[] {
  const visited = new Set<string>([`${ship.x},${ship.y}`]);
  const queue: Array<{ c: Coord; dist: number }> = [{ c: { x: ship.x, y: ship.y }, dist: 0 }];
  const reachable: Coord[] = [];

  while (queue.length > 0) {
    const current = queue.shift();
    if (!current) break;
    if (current.dist >= ship.move) continue;
    for (const next of neighbors8(current.c)) {
      const key = `${next.x},${next.y}`;
      if (visited.has(key)) continue;
      if (view.grid[next.y][next.x] === "island") continue;
      const occupant = shipAtView(view, next.x, next.y);
      if (occupant && occupant.id !== ship.id) continue;
      visited.add(key);
      reachable.push(next);
      queue.push({ c: next, dist: current.dist + 1 });
    }
  }
  return reachable;
}

export function fireableFromView(view: PlayerView, ship: PublicShip): Coord[] {
  const tiles: Coord[] = [];
  for (let y = 0; y < view.grid.length; y++) {
    for (let x = 0; x < view.grid[y].length; x++) {
      if (x === ship.x && y === ship.y) continue;
      if (chebyshev(ship, { x, y }) > ship.fireRange) continue;
      const occupant = shipAtView(view, x, y);
      if (occupant && occupant.owner === view.you) continue;
      tiles.push({ x, y });
    }
  }
  return tiles;
}

export function canFireNow(view: PlayerView): boolean {
  if (view.actionsUsed.fired) return false;
  if (!view.firstTurnFireAllowed && view.turn === 1) return false;
  return view.activePlayer === view.you && view.winner === null;
}

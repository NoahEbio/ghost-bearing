import { DIRS_8, GRID_SIZE } from "./constants";
import type { Coord } from "./types";

export function coordKey(c: Coord): string {
  return `${c.x},${c.y}`;
}

export function sameCoord(a: Coord, b: Coord): boolean {
  return a.x === b.x && a.y === b.y;
}

export function inBounds(c: Coord, size = GRID_SIZE): boolean {
  return c.x >= 0 && c.y >= 0 && c.x < size && c.y < size;
}

export function chebyshev(a: Coord, b: Coord): number {
  return Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
}

export function neighbors8(c: Coord): Coord[] {
  const out: Coord[] = [];
  for (const d of DIRS_8) {
    const n = { x: c.x + d.x, y: c.y + d.y };
    if (inBounds(n)) out.push(n);
  }
  return out;
}

/** Bresenham line including both endpoints. */
export function linePath(from: Coord, to: Coord): Coord[] {
  const points: Coord[] = [];
  let x0 = from.x;
  let y0 = from.y;
  const x1 = to.x;
  const y1 = to.y;
  const dx = Math.abs(x1 - x0);
  const dy = Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx - dy;

  while (true) {
    points.push({ x: x0, y: y0 });
    if (x0 === x1 && y0 === y1) break;
    const e2 = 2 * err;
    if (e2 > -dy) {
      err -= dy;
      x0 += sx;
    }
    if (e2 < dx) {
      err += dx;
      y0 += sy;
    }
  }
  return points;
}

export function cloneCoord(c: Coord): Coord {
  return { x: c.x, y: c.y };
}

/** Classic Sea Battle label: A1 is the north-west tile. */
export function formatGridLabel(c: Coord): string {
  return `${String.fromCharCode(65 + c.x)}${c.y + 1}`;
}

export function shipDisplayName(shipClass: string): string {
  return shipClass.charAt(0).toUpperCase() + shipClass.slice(1);
}

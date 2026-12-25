import { GRID_SIZE, MAP_ROWS } from "./constants";
import type { Cell } from "./types";

export function buildGrid(): Cell[][] {
  if (MAP_ROWS.length !== GRID_SIZE) {
    throw new Error("Map row count must match GRID_SIZE");
  }
  return MAP_ROWS.map((row, y) => {
    if (row.length !== GRID_SIZE) {
      throw new Error(`Map row ${y} has invalid width`);
    }
    return [...row].map((ch) => (ch === "#" ? "island" : "sea"));
  });
}

export function isIsland(grid: Cell[][], x: number, y: number): boolean {
  return grid[y]?.[x] === "island";
}

export function isSymmetric(grid: Cell[][]): boolean {
  const n = grid.length;
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      if (grid[y][x] !== grid[n - 1 - y][n - 1 - x]) return false;
    }
  }
  return true;
}

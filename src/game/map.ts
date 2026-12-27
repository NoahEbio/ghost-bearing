import type { Cell } from "./types";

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

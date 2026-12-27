import { describe, expect, it } from "vitest";
import {
  canRotate,
  chartsAreVaried,
  createGame,
  flagsConnected,
  generateChart,
  getReachableMoves,
  getShipCells,
  islandSpriteIndex,
  isSymmetric,
  mirrorCoord,
} from "../src/game";

const SEEDS = Array.from({ length: 80 }, (_, i) => i + 1);

describe("seeded charts", () => {
  it("keeps createGame deterministic for a seed and fresh otherwise", () => {
    const a = createGame({ seed: 77 });
    const b = createGame(77);
    expect(a.seed).toBe(77);
    expect(b.chartName).toBe(a.chartName);
    expect(b.bases).toEqual(a.bases);
    expect(b.ships.map((ship) => [ship.id, ship.bow, ship.heading])).toEqual(
      a.ships.map((ship) => [ship.id, ship.bow, ship.heading]),
    );
    const fresh = createGame();
    expect(fresh.seed).toBeGreaterThan(0);
    expect(fresh.chartName.length).toBeGreaterThan(0);
  });

  it("builds 180-degree symmetric islands and flags across 80 seeds", () => {
    for (const seed of SEEDS) {
      const chart = generateChart(seed);
      expect(isSymmetric(chart.grid)).toBe(true);
      for (let y = 0; y < 12; y++) {
        for (let x = 0; x < 12; x++) {
          const island = chart.grid[y][x] === "island";
          const mirrored = chart.grid[11 - y][11 - x] === "island";
          expect(island).toBe(mirrored);
        }
      }
      const [azure, crimson] = chart.bases;
      expect(crimson).toEqual(mirrorCoord(azure));
      expect(chart.grid[azure.y][azure.x]).toBe("sea");
      expect(chart.grid[crimson.y][crimson.x]).toBe("sea");
      expect(azure.y).toBeGreaterThanOrEqual(9);
      expect(flagsConnected(chart.grid, azure, crimson)).toBe(true);
    }
  });

  it("spawns legal independent fleets that can maneuver on turn 1", () => {
    for (const seed of SEEDS) {
      const state = createGame({ seed });
      const occupied = new Set<string>();
      for (const flag of state.flags) occupied.add(`${flag.x},${flag.y}`);
      for (const ship of state.ships) {
        const cells = getShipCells(ship);
        expect(cells).toHaveLength(ship.length);
        for (const cell of cells) {
          expect(state.grid[cell.y]?.[cell.x]).toBe("sea");
          const key = `${cell.x},${cell.y}`;
          expect(occupied.has(key)).toBe(false);
          occupied.add(key);
          if (ship.owner === 0) expect(cell.y).toBeGreaterThanOrEqual(8);
          else expect(cell.y).toBeLessThanOrEqual(3);
        }
        const moves = getReachableMoves(state, ship.id);
        const turns =
          ship.length > 1 && (canRotate(state, ship.id, "left") || canRotate(state, ship.id, "right"));
        expect(moves.length > 0 || turns).toBe(true);
      }
      expect(state.ships.filter((ship) => ship.owner === 0)).toHaveLength(4);
      expect(state.ships.filter((ship) => ship.class === "scout")).toHaveLength(4);
    }
  });

  it("varies island layouts, flag spots, and unmirrored fleets", () => {
    expect(chartsAreVaried(SEEDS)).toBe(true);
    const charts = SEEDS.map((seed) => generateChart(seed));
    const names = new Set(charts.map((chart) => chart.name));
    const layouts = new Set(charts.map((chart) => chart.grid.map((row) => row.join("")).join("/")));
    const flags = new Set(charts.map((chart) => `${chart.bases[0].x},${chart.bases[0].y}`));
    expect(names.size).toBeGreaterThanOrEqual(4);
    expect(layouts.size).toBeGreaterThanOrEqual(5);
    expect(flags.size).toBeGreaterThanOrEqual(3);

    const unmirrored = charts.filter((chart) =>
      (["scout1", "scout2", "cruiser", "battleship"] as const).some((slot) => {
        const azure = chart.spawns[0][slot];
        const crimson = chart.spawns[1][slot];
        const mirrored = mirrorCoord(azure.bow);
        return crimson.bow.x !== mirrored.x || crimson.bow.y !== mirrored.y;
      }),
    );
    expect(unmirrored.length).toBeGreaterThan(SEEDS.length * 0.8);

    const sprites = new Set<number>();
    const sample = generateChart(11);
    for (let y = 0; y < 12; y++) {
      for (let x = 0; x < 12; x++) {
        if (sample.grid[y][x] === "island") sprites.add(islandSpriteIndex(sample.seed, x, y));
      }
    }
    expect(sprites.size).toBe(2);
  });
});

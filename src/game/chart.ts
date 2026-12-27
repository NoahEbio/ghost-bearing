import { GRID_SIZE, SHIP_LENGTH } from "./constants";
import { inBounds } from "./geometry";
import { chooseRotation, getShipCells, stepCoord } from "./hull";
import { isSymmetric } from "./map";
import type { Cell, Coord, Heading, PlayerId, ShipLength, ShipSlot } from "./types";

export interface ChartPose {
  bow: Coord;
  heading: Heading;
}

export interface GeneratedChart {
  seed: number;
  name: string;
  grid: Cell[][];
  bases: [Coord, Coord];
  spawns: Record<PlayerId, Record<ShipSlot, ChartPose>>;
}

interface Archetype {
  name: string;
  rows: string[];
}

const ARCHETYPES: Archetype[] = [
  {
    name: "Twin Channels",
    rows: [
      "............",
      "............",
      "...#....#...",
      "...#....#...",
      "............",
      "............",
      "............",
      "............",
      "...#....#...",
      "...#....#...",
      "............",
      "............",
    ],
  },
  {
    name: "Central Atoll",
    rows: [
      "............",
      "............",
      "............",
      ".....##.....",
      "....#..#....",
      "....#..#....",
      "....#..#....",
      "....#..#....",
      ".....##.....",
      "............",
      "............",
      "............",
    ],
  },
  {
    name: "Archipelago",
    rows: [
      "............",
      "...#....#...",
      "............",
      ".....#......",
      "............",
      ".#........#.",
      ".#........#.",
      "............",
      "......#.....",
      "............",
      "...#....#...",
      "............",
    ],
  },
  {
    name: "Flank Shoals",
    rows: [
      "............",
      "#..........#",
      "#..........#",
      "............",
      "............",
      "#..........#",
      "#..........#",
      "............",
      "............",
      "#..........#",
      "#..........#",
      "............",
    ],
  },
  {
    name: "Split Straits",
    rows: [
      "............",
      "............",
      "............",
      "...##..##...",
      "............",
      "............",
      "............",
      "............",
      "...##..##...",
      "............",
      "............",
      "............",
    ],
  },
];

const HEADINGS: Heading[] = ["N", "E", "S", "W"];
const SLOTS: ShipSlot[] = ["battleship", "cruiser", "scout1", "scout2"];

function mulberry32(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

function pick<T>(rng: () => number, items: T[]): T {
  return items[Math.floor(rng() * items.length)] as T;
}

function shuffle<T>(rng: () => number, items: T[]): T[] {
  const next = [...items];
  for (let i = next.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [next[i], next[j]] = [next[j] as T, next[i] as T];
  }
  return next;
}

export function mirrorCoord(coord: Coord): Coord {
  return { x: GRID_SIZE - 1 - coord.x, y: GRID_SIZE - 1 - coord.y };
}

export function freshSeed(): number {
  return (Math.floor(Math.random() * 0x7fffffff) || 1) >>> 0;
}

export function chartSeedCode(seed: number): string {
  return `#${(seed >>> 0).toString(36).toUpperCase()}`;
}

export function islandSpriteIndex(seed: number, x: number, y: number): 1 | 2 {
  const mixed = Math.imul(seed ^ Math.imul(x + 1, 374761393) ^ Math.imul(y + 1, 668265263), 1274126177);
  return ((mixed >>> 0) & 1) === 0 ? 1 : 2;
}

function rowsToGrid(rows: string[]): Cell[][] {
  return rows.map((row) => [...row].map((ch) => (ch === "#" ? "island" : "sea")));
}

function mirrorGrid(grid: Cell[][]): Cell[][] {
  return grid.map((row, y) => row.map((_, x) => grid[GRID_SIZE - 1 - y][GRID_SIZE - 1 - x] as Cell));
}

function flipHorizontal(grid: Cell[][]): Cell[][] {
  return grid.map((row) => [...row].reverse());
}

function seaAt(grid: Cell[][], x: number, y: number): boolean {
  return grid[y]?.[x] === "sea";
}

function openWater(grid: Cell[][], coord: Coord): boolean {
  if (!seaAt(grid, coord.x, coord.y)) return false;
  let open = 0;
  for (const [dx, dy] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ] as const) {
    if (seaAt(grid, coord.x + dx, coord.y + dy)) open += 1;
  }
  return open >= 2;
}

export function flagsConnected(grid: Cell[][], from: Coord, to: Coord): boolean {
  if (!seaAt(grid, from.x, from.y) || !seaAt(grid, to.x, to.y)) return false;
  const seen = new Set<string>([`${from.x},${from.y}`]);
  const queue: Coord[] = [{ ...from }];
  while (queue.length > 0) {
    const current = queue.shift();
    if (!current) break;
    if (current.x === to.x && current.y === to.y) return true;
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const) {
      const next = { x: current.x + dx, y: current.y + dy };
      const key = `${next.x},${next.y}`;
      if (!inBounds(next) || seen.has(key) || !seaAt(grid, next.x, next.y)) continue;
      seen.add(key);
      queue.push(next);
    }
  }
  return false;
}

function poseFits(grid: Cell[][], pose: ChartPose, length: ShipLength, blocked: Set<string>): boolean {
  for (const cell of getShipCells({ ...pose, length })) {
    if (!inBounds(cell) || !seaAt(grid, cell.x, cell.y) || blocked.has(`${cell.x},${cell.y}`)) return false;
  }
  return true;
}

function homeRows(owner: PlayerId): number[] {
  return owner === 0 ? [8, 9, 10, 11] : [0, 1, 2, 3];
}

function inwardHeading(owner: PlayerId): Heading {
  return owner === 0 ? "N" : "S";
}

function candidatePoses(owner: PlayerId, length: ShipLength): ChartPose[] {
  const poses: ChartPose[] = [];
  const preferred = inwardHeading(owner);
  const headings = [preferred, ...HEADINGS.filter((heading) => heading !== preferred)];
  for (const heading of headings) {
    for (const y of homeRows(owner)) {
      for (let x = 0; x < GRID_SIZE; x++) {
        const pose = { bow: { x, y }, heading };
        const cells = getShipCells({ ...pose, length });
        if (cells.every((cell) => homeRows(owner).includes(cell.y))) poses.push(pose);
      }
    }
  }
  return poses;
}

function canManeuver(grid: Cell[][], pose: ChartPose, length: ShipLength, blocked: Set<string>): boolean {
  for (const dir of [1, -1] as const) {
    const bow = stepCoord(pose.bow, pose.heading, dir);
    if (poseFits(grid, { bow, heading: pose.heading }, length, blocked)) return true;
  }
  if (length === 1) {
    for (const heading of HEADINGS) {
      const bow = stepCoord(pose.bow, heading, 1);
      if (poseFits(grid, { bow, heading }, 1, blocked)) return true;
    }
    return false;
  }
  for (const direction of ["left", "right"] as const) {
    const choice = chooseRotation({ ...pose, length }, direction, (next) => poseFits(grid, next, length, blocked));
    if (choice) return true;
  }
  return false;
}

function canReachCenter(grid: Cell[][], start: ChartPose, length: ShipLength, move: number, blocked: Set<string>): boolean {
  const keyOf = (pose: ChartPose) => `${pose.bow.x},${pose.bow.y},${pose.heading}`;
  const seen = new Set<string>([keyOf(start)]);
  const queue: ChartPose[] = [start];
  while (queue.length > 0) {
    const pose = queue.shift();
    if (!pose) break;
    if (getShipCells({ ...pose, length }).some((cell) => cell.y >= 4 && cell.y <= 7)) return true;
    for (const dir of [1, -1] as const) {
      let bow = { ...pose.bow };
      for (let step = 1; step <= move; step++) {
        bow = stepCoord(bow, pose.heading, dir);
        const next = { bow, heading: pose.heading };
        if (!poseFits(grid, next, length, blocked)) break;
        const key = keyOf(next);
        if (!seen.has(key)) {
          seen.add(key);
          queue.push(next);
        }
      }
    }
    if (length > 1) {
      for (const direction of ["left", "right"] as const) {
        const choice = chooseRotation({ ...pose, length }, direction, (next) => poseFits(grid, next, length, blocked));
        if (!choice) continue;
        const next = { bow: choice.pose.bow, heading: choice.pose.heading };
        const key = keyOf(next);
        if (!seen.has(key)) {
          seen.add(key);
          queue.push(next);
        }
      }
    } else {
      for (const heading of HEADINGS) {
        const bow = stepCoord(pose.bow, heading, 1);
        const next = { bow, heading };
        if (!poseFits(grid, next, 1, blocked)) continue;
        const key = keyOf(next);
        if (!seen.has(key)) {
          seen.add(key);
          queue.push(next);
        }
      }
    }
  }
  return false;
}

function battleshipCanCover(grid: Cell[][], flag: Coord): boolean {
  for (const heading of HEADINGS) {
    for (let y = 0; y < GRID_SIZE; y++) {
      for (let x = 0; x < GRID_SIZE; x++) {
        const pose = { bow: { x, y }, heading };
        if (!poseFits(grid, pose, 3, new Set())) continue;
        if (getShipCells({ ...pose, length: 3 }).some((cell) => cell.x === flag.x && cell.y === flag.y)) {
          return true;
        }
      }
    }
  }
  return false;
}

function canReachFlag(
  grid: Cell[][],
  start: ChartPose,
  length: ShipLength,
  move: number,
  goal: Coord,
  blocked: Set<string>,
): boolean {
  const keyOf = (pose: ChartPose) => `${pose.bow.x},${pose.bow.y},${pose.heading}`;
  const seen = new Set<string>([keyOf(start)]);
  const queue: ChartPose[] = [start];
  while (queue.length > 0) {
    const pose = queue.shift();
    if (!pose) break;
    if (getShipCells({ ...pose, length }).some((cell) => cell.x === goal.x && cell.y === goal.y)) return true;
    for (const dir of [1, -1] as const) {
      let bow = { ...pose.bow };
      for (let step = 1; step <= move; step++) {
        bow = stepCoord(bow, pose.heading, dir);
        const next = { bow: { ...bow }, heading: pose.heading };
        if (!poseFits(grid, next, length, blocked)) break;
        const key = keyOf(next);
        if (!seen.has(key)) {
          seen.add(key);
          queue.push(next);
        }
      }
    }
    if (length > 1) {
      for (const direction of ["left", "right"] as const) {
        const choice = chooseRotation({ ...pose, length }, direction, (next) => poseFits(grid, next, length, blocked));
        if (!choice) continue;
        const next = { bow: { ...choice.pose.bow }, heading: choice.pose.heading };
        const key = keyOf(next);
        if (!seen.has(key)) {
          seen.add(key);
          queue.push(next);
        }
      }
    }
  }
  return false;
}

function flagCandidates(grid: Cell[][]): Coord[] {
  const spots: Coord[] = [];
  for (const y of [9, 10, 11]) {
    for (const x of [1, 2, 3, 5, 6, 8, 9, 10]) {
      const coord = { x, y };
      const mirrored = mirrorCoord(coord);
      if (
        openWater(grid, coord) &&
        openWater(grid, mirrored) &&
        battleshipCanCover(grid, coord) &&
        battleshipCanCover(grid, mirrored)
      ) {
        spots.push(coord);
      }
    }
  }
  return spots;
}

function placeFleet(
  grid: Cell[][],
  owner: PlayerId,
  flag: Coord,
  rng: () => number,
): Record<ShipSlot, ChartPose> | null {
  const blocked = new Set<string>([`${flag.x},${flag.y}`]);
  const spawns = {} as Record<ShipSlot, ChartPose>;
  for (const slot of SLOTS) {
    const length = slot === "battleship" ? SHIP_LENGTH.battleship : slot === "cruiser" ? SHIP_LENGTH.cruiser : 1;
    const preferred = inwardHeading(owner);
    const fitting = candidatePoses(owner, length).filter((pose) => poseFits(grid, pose, length, blocked));
    const options = [
      ...shuffle(rng, fitting.filter((pose) => pose.heading === preferred)),
      ...shuffle(rng, fitting.filter((pose) => pose.heading !== preferred)),
    ];
    const chosen = options.find((pose) => canManeuver(grid, pose, length, blocked));
    if (!chosen) return null;
    spawns[slot] = chosen;
    for (const cell of getShipCells({ ...chosen, length })) blocked.add(`${cell.x},${cell.y}`);
  }
  return spawns;
}

function fleetReady(
  grid: Cell[][],
  flag: Coord,
  enemyFlag: Coord,
  spawns: Record<ShipSlot, ChartPose>,
): boolean {
  const occupied = new Map<ShipSlot, string[]>();
  for (const slot of SLOTS) {
    const length: ShipLength = slot === "battleship" ? 3 : slot === "cruiser" ? 2 : 1;
    occupied.set(
      slot,
      getShipCells({ ...spawns[slot], length }).map((cell) => `${cell.x},${cell.y}`),
    );
  }
  for (const slot of SLOTS) {
    const length: ShipLength = slot === "battleship" ? 3 : slot === "cruiser" ? 2 : 1;
    const move = slot === "battleship" ? 4 : slot === "cruiser" ? 3 : 5;
    const blocked = new Set<string>([`${flag.x},${flag.y}`]);
    for (const other of SLOTS) {
      if (other === slot) continue;
      for (const key of occupied.get(other) ?? []) blocked.add(key);
    }
    if (!canManeuver(grid, spawns[slot], length, blocked)) return false;
    if (length > 1 && !canReachCenter(grid, spawns[slot], length, move, blocked)) return false;
    if (length > 1 && !canReachFlag(grid, spawns[slot], length, move, enemyFlag, blocked)) return false;
  }
  return true;
}

function buildGridFor(archetype: Archetype, rng: () => number): Cell[][] {
  let grid = rowsToGrid(archetype.rows);
  if (rng() < 0.5) grid = flipHorizontal(grid);
  if (!isSymmetric(grid)) grid = mirrorGrid(grid);
  return grid;
}

function tryChart(seed: number, attempt: number): GeneratedChart | null {
  const rng = mulberry32((seed + attempt * 9973) >>> 0);
  const archetype = ARCHETYPES[(seed + attempt) % ARCHETYPES.length] ?? ARCHETYPES[0];
  if (!archetype) return null;
  const grid = buildGridFor(archetype, rng);
  if (!isSymmetric(grid)) return null;
  const flags = flagCandidates(grid);
  if (flags.length === 0) return null;
  const azureFlag = pick(rng, flags);
  const crimsonFlag = mirrorCoord(azureFlag);
  if (!flagsConnected(grid, azureFlag, crimsonFlag)) return null;

  const azure = placeFleet(grid, 0, azureFlag, mulberry32((seed ^ 0xa5a5a5a5 ^ attempt) >>> 0));
  const crimson = placeFleet(grid, 1, crimsonFlag, mulberry32((seed ^ 0xc3c3c3c3 ^ attempt) >>> 0));
  if (!azure || !crimson) return null;
  if (!fleetReady(grid, azureFlag, crimsonFlag, azure) || !fleetReady(grid, crimsonFlag, azureFlag, crimson)) return null;

  return {
    seed,
    name: archetype.name,
    grid,
    bases: [azureFlag, crimsonFlag],
    spawns: { 0: azure, 1: crimson },
  };
}

function fallbackChart(seed: number): GeneratedChart {
  const archetype = ARCHETYPES[0] as Archetype;
  const grid = rowsToGrid(archetype.rows);
  const bases: [Coord, Coord] = [
    { x: 6, y: 11 },
    { x: 5, y: 0 },
  ];
  return {
    seed,
    name: archetype.name,
    grid,
    bases,
    spawns: {
      0: {
        scout1: { bow: { x: 1, y: 11 }, heading: "N" },
        scout2: { bow: { x: 3, y: 11 }, heading: "N" },
        cruiser: { bow: { x: 8, y: 10 }, heading: "N" },
        battleship: { bow: { x: 10, y: 8 }, heading: "N" },
      },
      1: {
        scout1: { bow: { x: 2, y: 0 }, heading: "S" },
        scout2: { bow: { x: 9, y: 0 }, heading: "S" },
        cruiser: { bow: { x: 4, y: 1 }, heading: "S" },
        battleship: { bow: { x: 1, y: 3 }, heading: "S" },
      },
    },
  };
}

export function generateChart(seed: number): GeneratedChart {
  const normalized = seed >>> 0 || 1;
  for (let attempt = 0; attempt < 48; attempt++) {
    const chart = tryChart(normalized, attempt);
    if (chart) return chart;
  }
  return fallbackChart(normalized);
}

export function chartsAreVaried(seeds: number[]): boolean {
  const charts = seeds.map((seed) => generateChart(seed));
  const layouts = new Set(charts.map((chart) => chart.grid.map((row) => row.join("")).join("/")));
  const flags = new Set(charts.map((chart) => `${chart.bases[0].x},${chart.bases[0].y}`));
  const unmirrored = charts.some((chart) =>
    SLOTS.some((slot) => {
      const azure = chart.spawns[0][slot];
      const crimson = chart.spawns[1][slot];
      const mirrored = mirrorCoord(azure.bow);
      return crimson.bow.x !== mirrored.x || crimson.bow.y !== mirrored.y;
    }),
  );
  return layouts.size >= 3 && flags.size >= 3 && unmirrored;
}

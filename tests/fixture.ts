import { createGame } from "../src/game";
import type { Cell, GameState, Heading } from "../src/game";

const CLASSIC_ROWS = [
  "............",
  "............",
  "...##..##...",
  "...#....#...",
  "............",
  "..##....##..",
  "..##....##..",
  "............",
  "...#....#...",
  "...##..##...",
  "............",
  "............",
];

function classicGrid(): Cell[][] {
  return CLASSIC_ROWS.map((row) => [...row].map((ch) => (ch === "#" ? "island" : "sea")));
}

const CLASSIC_POSES: Array<{ id: string; x: number; y: number; heading: Heading }> = [
  { id: "p0-scout1", x: 2, y: 11, heading: "N" },
  { id: "p0-scout2", x: 4, y: 11, heading: "N" },
  { id: "p0-cruiser", x: 5, y: 10, heading: "N" },
  { id: "p0-battleship", x: 10, y: 8, heading: "N" },
  { id: "p1-scout1", x: 9, y: 0, heading: "S" },
  { id: "p1-scout2", x: 7, y: 0, heading: "S" },
  { id: "p1-cruiser", x: 6, y: 1, heading: "S" },
  { id: "p1-battleship", x: 1, y: 3, heading: "S" },
];

/** Stable Twin Channels fixture for rule tests that need known tiles. */
export function classicGame(options: { firstTurnFireAllowed?: boolean } = {}): GameState {
  const state = createGame({
    seed: 42,
    firstTurnFireAllowed: options.firstTurnFireAllowed ?? true,
  });
  state.grid = classicGrid();
  state.chartName = "Classic Lanes";
  state.bases = [
    { x: 6, y: 11 },
    { x: 5, y: 0 },
  ];
  for (const pose of CLASSIC_POSES) {
    const ship = state.ships.find((item) => item.id === pose.id);
    if (!ship) throw new Error(pose.id);
    ship.bow = { x: pose.x, y: pose.y };
    ship.heading = pose.heading;
  }
  for (const flag of state.flags) {
    const home = state.bases[flag.owner];
    flag.home = { ...home };
    flag.x = home.x;
    flag.y = home.y;
    flag.carriedBy = null;
    flag.dropped = false;
  }
  return state;
}

import { createGame } from "./engine";
import type { Cell, GameState, Heading } from "./types";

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

function sinkExcept(state: GameState, keep: string[]): void {
  for (const ship of state.ships) {
    if (keep.includes(ship.id)) continue;
    ship.sunk = true;
    ship.hp = 0;
  }
}

function place(state: GameState, id: string, x: number, y: number, heading: Heading): void {
  const ship = state.ships.find((item) => item.id === id);
  if (!ship) throw new Error(id);
  ship.bow = { x, y };
  ship.heading = heading;
  ship.sunk = false;
}

function openScenario(seed: number): GameState {
  const state = createGame({ seed });
  state.grid = classicGrid();
  state.chartName = "Classic Lanes";
  state.bases = [
    { x: 6, y: 11 },
    { x: 5, y: 0 },
  ];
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

/** Late match: two living Azure ships, open water, and a shot after a short sail. */
export function createLateGameScenario(): GameState {
  const state = openScenario(34);
  state.turn = 34;
  state.activePlayer = 0;
  state.actionsUsed = { moved: false, fired: false };
  sinkExcept(state, ["p0-battleship", "p0-scout1", "p1-battleship"]);
  place(state, "p0-battleship", 6, 8, "N");
  place(state, "p0-scout1", 1, 10, "N");
  place(state, "p1-battleship", 6, 4, "S");
  return state;
}

/** Crimson can sink the Azure scout, leaving the battleship to act. */
export function createSinkSelectionScenario(): GameState {
  const state = openScenario(31);
  state.turn = 31;
  state.activePlayer = 1;
  state.actionsUsed = { moved: false, fired: false };
  sinkExcept(state, ["p0-scout1", "p0-battleship", "p1-battleship"]);
  place(state, "p0-scout1", 1, 6, "N");
  const scout = state.ships.find((ship) => ship.id === "p0-scout1");
  if (scout) scout.hp = 1;
  place(state, "p0-battleship", 6, 9, "N");
  place(state, "p1-battleship", 1, 3, "S");
  return state;
}

/** Azure can sink the last Crimson ship and win by elimination. */
export function createFinalSinkScenario(): GameState {
  const state = openScenario(41);
  state.turn = 41;
  state.activePlayer = 0;
  state.actionsUsed = { moved: false, fired: false };
  sinkExcept(state, ["p0-battleship", "p1-scout1"]);
  place(state, "p0-battleship", 1, 9, "N");
  place(state, "p1-scout1", 1, 6, "N");
  const scout = state.ships.find((ship) => ship.id === "p1-scout1");
  if (scout) scout.hp = 1;
  return state;
}

/** Crimson AI can sink the last Azure ship, so the human loses. */
export function createDefeatScenario(): GameState {
  const state = openScenario(43);
  state.turn = 43;
  state.activePlayer = 1;
  state.actionsUsed = { moved: true, fired: false };
  sinkExcept(state, ["p0-scout1", "p1-battleship"]);
  place(state, "p0-scout1", 1, 6, "N");
  const scout = state.ships.find((ship) => ship.id === "p0-scout1");
  if (scout) scout.hp = 1;
  place(state, "p1-battleship", 1, 3, "S");
  return state;
}

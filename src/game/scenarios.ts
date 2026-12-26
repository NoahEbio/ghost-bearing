import { createGame } from "./engine";
import type { GameState, Heading } from "./types";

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

/** Late match: two living Azure ships, open water, and a shot after a short sail. */
export function createLateGameScenario(): GameState {
  const state = createGame();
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
  const state = createGame();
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

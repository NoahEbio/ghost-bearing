import { describe, expect, it } from "vitest";
import {
  canRotate,
  getReachableMoves,
  getShipCells,
  moveShip,
  rotateShip,
} from "../src/game";
import type { GameState, Heading } from "../src/game";
import { classicGame } from "./fixture";

function must<T extends { ok: boolean }>(result: T): asserts result is T & { ok: true } {
  expect(result.ok).toBe(true);
}

function place(state: GameState, id: string, x: number, y: number, heading?: Heading): GameState {
  const next = structuredClone(state);
  const ship = next.ships.find((s) => s.id === id);
  if (!ship) throw new Error(id);
  ship.bow = { x, y };
  if (heading) ship.heading = heading;
  return next;
}

function sinkOthers(state: GameState, keep: string[]): GameState {
  const next = structuredClone(state);
  for (const ship of next.ships) {
    if (!keep.includes(ship.id)) {
      ship.sunk = true;
      ship.hp = 0;
    }
  }
  return next;
}

describe("selectable pivots", () => {
  it("rotates a cruiser around the bow or the stern", () => {
    const stern = rotateShip(classicGame(), "p0-cruiser", "right", 1);
    must(stern);
    const sternShip = stern.state.ships.find((ship) => ship.id === "p0-cruiser");
    expect(sternShip?.heading).toBe("E");
    expect(getShipCells(sternShip!)).toEqual([
      { x: 6, y: 11 },
      { x: 5, y: 11 },
    ]);

    const bow = rotateShip(classicGame(), "p0-cruiser", "right", 0);
    must(bow);
    const bowShip = bow.state.ships.find((ship) => ship.id === "p0-cruiser");
    expect(bowShip?.heading).toBe("E");
    expect(getShipCells(bowShip!)).toEqual([
      { x: 5, y: 10 },
      { x: 4, y: 10 },
    ]);
  });

  it("rotates a battleship around bow, center, or stern", () => {
    let state = sinkOthers(classicGame(), ["p0-battleship"]);
    state = place(state, "p0-battleship", 5, 4, "N");

    const bow = rotateShip(state, "p0-battleship", "right", 0);
    must(bow);
    expect(getShipCells(bow.state.ships.find((ship) => ship.id === "p0-battleship")!)).toEqual([
      { x: 5, y: 4 },
      { x: 4, y: 4 },
      { x: 3, y: 4 },
    ]);

    const center = rotateShip(state, "p0-battleship", "right", 1);
    must(center);
    expect(getShipCells(center.state.ships.find((ship) => ship.id === "p0-battleship")!)).toEqual([
      { x: 6, y: 5 },
      { x: 5, y: 5 },
      { x: 4, y: 5 },
    ]);

    const stern = rotateShip(state, "p0-battleship", "right", 2);
    must(stern);
    expect(getShipCells(stern.state.ships.find((ship) => ship.id === "p0-battleship")!)).toEqual([
      { x: 7, y: 6 },
      { x: 6, y: 6 },
      { x: 5, y: 6 },
    ]);
  });

  it("rejects a blocked explicit pivot and an out-of-range pivot", () => {
    let state = classicGame();
    state = place(state, "p0-scout1", 9, 9);
    expect(canRotate(state, "p0-battleship", "right", 1)).toBe(false);
    const blocked = rotateShip(state, "p0-battleship", "right", 1);
    expect(blocked.ok).toBe(false);
    const invalid = rotateShip(classicGame(), "p0-cruiser", "left", 2);
    expect(invalid.ok).toBe(false);
    if (!invalid.ok) expect(invalid.error).toMatch(/pivot/i);
  });

  it("falls back from a blocked default pivot when none is chosen", () => {
    let blocked = classicGame();
    blocked = place(blocked, "p0-scout2", 6, 11);
    const fallback = rotateShip(blocked, "p0-cruiser", "right");
    must(fallback);
    expect(getShipCells(fallback.state.ships.find((ship) => ship.id === "p0-cruiser")!)).toEqual([
      { x: 5, y: 10 },
      { x: 4, y: 10 },
    ]);
  });
});

describe("tap-where-the-end-lands sailing", () => {
  it("lands the bow on a forward tile and the stern on a reverse tile", () => {
    let state = sinkOthers(classicGame(), ["p0-battleship"]);
    state = place(state, "p0-battleship", 5, 6, "N");
    const moves = getReachableMoves(state, "p0-battleship");
    expect(moves.some((c) => c.x === 5 && c.y === 5)).toBe(true);
    expect(moves.some((c) => c.x === 5 && c.y === 9)).toBe(true);
    expect(moves.some((c) => c.x === 5 && c.y === 8)).toBe(false);

    const forward = moveShip(state, "p0-battleship", { x: 5, y: 4 });
    must(forward);
    const ahead = forward.state.ships.find((ship) => ship.id === "p0-battleship");
    expect(ahead?.heading).toBe("N");
    expect(ahead?.bow).toEqual({ x: 5, y: 4 });
    expect(getShipCells(ahead!)).toEqual([
      { x: 5, y: 4 },
      { x: 5, y: 5 },
      { x: 5, y: 6 },
    ]);

    const reverse = moveShip(state, "p0-battleship", { x: 5, y: 10 });
    must(reverse);
    const back = reverse.state.ships.find((ship) => ship.id === "p0-battleship");
    expect(back?.heading).toBe("N");
    expect(back?.bow).toEqual({ x: 5, y: 8 });
    expect(getShipCells(back!)).toEqual([
      { x: 5, y: 8 },
      { x: 5, y: 9 },
      { x: 5, y: 10 },
    ]);
  });

  it("enforces move range and blocked reverse paths", () => {
    let state = sinkOthers(classicGame(), ["p0-battleship"]);
    state = place(state, "p0-battleship", 5, 6, "N");
    const tooFar = moveShip(state, "p0-battleship", { x: 5, y: 1 });
    expect(tooFar.ok).toBe(false);
    state = place(state, "p0-battleship", 2, 7, "N");
    expect(getReachableMoves(state, "p0-battleship").some((c) => c.x === 2 && c.y === 6)).toBe(false);
    const blocked = moveShip(state, "p0-battleship", { x: 2, y: 6 });
    expect(blocked.ok).toBe(false);
  });
});

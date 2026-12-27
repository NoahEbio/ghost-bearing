import { describe, expect, it } from "vitest";
import {
  canRotate,
  createGame,
  createLateGameScenario,
  createSinkSelectionScenario,
  endTurn,
  applyAction,
  commitFire,
  fireShot,
  formatGridLabel,
  getFireableTiles,
  getPlayerView,
  getReachableMoves,
  getShipCells,
  isSymmetric,
  livingShips,
  moveShip,
  mulberry32,
  payloadLeaksHiddenShips,
  pivotCell,
  playAiTurn,
  rotateShip,
  undoTurn,
  visibleTiles,
} from "../src/game";
import type { GameState, Heading } from "../src/game";
import { classicGame } from "./fixture";

function must<T extends { ok: boolean }>(result: T): asserts result is T & { ok: true } {
  expect(result.ok).toBe(true);
}

function armedGame(): GameState {
  return classicGame({ firstTurnFireAllowed: true });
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

describe("labels", () => {
  it("formats classic Sea Battle grid labels", () => {
    expect(formatGridLabel({ x: 9, y: 6 })).toBe("J7");
    expect(formatGridLabel({ x: 0, y: 0 })).toBe("A1");
    expect(formatGridLabel({ x: 11, y: 11 })).toBe("L12");
  });
});

describe("map", () => {
  it("is a 12×12 rotationally symmetric chart with islands", () => {
    const state = createGame({ seed: 19 });
    expect(state.grid).toHaveLength(12);
    expect(state.grid[0]).toHaveLength(12);
    expect(isSymmetric(state.grid)).toBe(true);
    expect(state.grid.flat().some((c) => c === "island")).toBe(true);
  });
});

describe("multi-tile footprints", () => {
  it("derives hull cells from bow, heading, and length", () => {
    expect(getShipCells({ bow: { x: 4, y: 4 }, heading: "N", length: 1 })).toEqual([{ x: 4, y: 4 }]);
    expect(getShipCells({ bow: { x: 4, y: 4 }, heading: "N", length: 2 })).toEqual([
      { x: 4, y: 4 },
      { x: 4, y: 5 },
    ]);
    expect(getShipCells({ bow: { x: 4, y: 4 }, heading: "E", length: 3 })).toEqual([
      { x: 4, y: 4 },
      { x: 3, y: 4 },
      { x: 2, y: 4 },
    ]);
  });

  it("spawns every fleet ship on open sea with the locked lengths", () => {
    const state = createGame({ seed: 23 });
    const occupied = new Set<string>();
    for (const ship of state.ships) {
      expect(ship.length).toBe(ship.class === "scout" ? 1 : ship.class === "cruiser" ? 2 : 3);
      const cells = getShipCells(ship);
      expect(cells).toHaveLength(ship.length);
      for (const cell of cells) {
        expect(state.grid[cell.y][cell.x]).toBe("sea");
        const key = `${cell.x},${cell.y}`;
        expect(occupied.has(key)).toBe(false);
        occupied.add(key);
      }
    }
    expect(state.ships.filter((s) => s.owner === 0)).toHaveLength(4);
    expect(state.ships.filter((s) => s.owner === 1 && s.class === "scout")).toHaveLength(2);
  });

  it("keeps a strict Scout < Cruiser < Battleship HP order and battleship damage 2", () => {
    const state = createGame({ seed: 23 });
    const scout = state.ships.find((s) => s.slot === "scout1");
    const cruiser = state.ships.find((s) => s.slot === "cruiser");
    const battleship = state.ships.find((s) => s.slot === "battleship");
    expect(scout && cruiser && battleship).toBeTruthy();
    if (!scout || !cruiser || !battleship) return;
    expect(scout.hp).toBeLessThan(cruiser.hp);
    expect(cruiser.hp).toBeLessThan(battleship.hp);
    expect(scout).toMatchObject({ hp: 3, move: 5, vision: 3, fireRange: 3, damage: 1 });
    expect(cruiser).toMatchObject({ hp: 4, move: 3, vision: 4, fireRange: 4, damage: 1 });
    expect(battleship).toMatchObject({ hp: 5, move: 4, vision: 3, fireRange: 3, damage: 2 });
  });

  it("spins a battleship in place around its center tile on every heading", () => {
    let state = classicGame();
    const expected: Array<{ heading: Heading; bow: { x: number; y: number }; cells: Array<{ x: number; y: number }> }> = [
      { heading: "E", bow: { x: 11, y: 9 }, cells: [{ x: 11, y: 9 }, { x: 10, y: 9 }, { x: 9, y: 9 }] },
      { heading: "S", bow: { x: 10, y: 10 }, cells: [{ x: 10, y: 10 }, { x: 10, y: 9 }, { x: 10, y: 8 }] },
      { heading: "W", bow: { x: 9, y: 9 }, cells: [{ x: 9, y: 9 }, { x: 10, y: 9 }, { x: 11, y: 9 }] },
      { heading: "N", bow: { x: 10, y: 8 }, cells: [{ x: 10, y: 8 }, { x: 10, y: 9 }, { x: 10, y: 10 }] },
    ];
    for (const step of expected) {
      const before = state.ships.find((ship) => ship.id === "p0-battleship");
      expect(pivotCell(before!)).toEqual({ x: 10, y: 9 });
      state = structuredClone(state);
      state.actionsUsed.moved = false;
      const turned = rotateShip(state, "p0-battleship", "right");
      must(turned);
      const battleship = turned.state.ships.find((ship) => ship.id === "p0-battleship");
      expect(battleship?.heading).toBe(step.heading);
      expect(battleship?.bow).toEqual(step.bow);
      expect(getShipCells(battleship!)).toEqual(step.cells);
      expect(pivotCell(battleship!)).toEqual({ x: 10, y: 9 });
      state = turned.state;
    }
  });

  it("pivots a cruiser around its stern and falls back to the bow when the stern swing is blocked", () => {
    const open = rotateShip(classicGame(), "p0-cruiser", "right");
    must(open);
    const cruiser = open.state.ships.find((ship) => ship.id === "p0-cruiser");
    expect(cruiser?.heading).toBe("E");
    expect(cruiser?.bow).toEqual({ x: 6, y: 11 });
    expect(getShipCells(cruiser!)).toEqual([
      { x: 6, y: 11 },
      { x: 5, y: 11 },
    ]);
    expect(pivotCell({ bow: { x: 5, y: 10 }, heading: "N", length: 2 })).toEqual({ x: 5, y: 11 });

    let blocked = classicGame();
    blocked = place(blocked, "p0-scout2", 6, 11);
    expect(canRotate(blocked, "p0-cruiser", "right")).toBe(true);
    const fallback = rotateShip(blocked, "p0-cruiser", "right");
    must(fallback);
    const swung = fallback.state.ships.find((ship) => ship.id === "p0-cruiser");
    expect(swung?.heading).toBe("E");
    expect(swung?.bow).toEqual({ x: 5, y: 10 });
    expect(getShipCells(swung!)).toEqual([
      { x: 5, y: 10 },
      { x: 4, y: 10 },
    ]);
  });

  it("places Azure and Crimson fleets independently instead of as 180-degree mirrors", () => {
    const mirroredSeeds = [11, 19, 23, 31, 41].filter((seed) => {
      const state = createGame({ seed });
      return state.ships
        .filter((s) => s.owner === 0)
        .every((ship) => {
          const mate = state.ships.find((s) => s.owner === 1 && s.slot === ship.slot);
          return Boolean(mate && mate.bow.x === 11 - ship.bow.x && mate.bow.y === 11 - ship.bow.y);
        });
    });
    expect(mirroredSeeds.length).toBeLessThan(5);
  });
});

describe("movement", () => {
  it("lets a scout sail cardinally up to its move range and face the last step", () => {
    const state = classicGame();
    const scoutMove = state.ships.find((s) => s.id === "p0-scout1")?.move ?? 0;
    const moves = getReachableMoves(state, "p0-scout1");
    expect(scoutMove).toBe(5);
    expect(moves.some((c) => c.x === 1 && c.y === 7)).toBe(true);
    expect(moves.some((c) => c.x === 1 && c.y === 6)).toBe(false);
    expect(moves.some((c) => c.x === 2 && c.y === 6)).toBe(false);
    expect(moves.some((c) => c.x === 3 && c.y === 10)).toBe(true);
    const dest = { x: 1, y: 7 };
    const moved = moveShip(state, "p0-scout1", dest);
    must(moved);
    const scout = moved.state.ships.find((s) => s.id === "p0-scout1");
    expect(scout?.bow).toEqual(dest);
    expect(scout?.heading).toBe("W");
    expect(moved.state.actionsUsed.moved).toBe(true);
  });

  it("blocks scout movement onto islands", () => {
    let state = classicGame();
    state = place(state, "p0-scout1", 3, 4);
    const moves = getReachableMoves(state, "p0-scout1");
    expect(moves.some((c) => c.x === 3 && c.y === 3)).toBe(false);
    const blocked = moveShip(state, "p0-scout1", { x: 3, y: 3 });
    expect(blocked.ok).toBe(false);
  });

  it("lets a cruiser sail forward or backward along its heading", () => {
    const state = classicGame();
    const moves = getReachableMoves(state, "p0-cruiser");
    const cruiserMove = state.ships.find((s) => s.id === "p0-cruiser")?.move ?? 0;
    expect(moves).toEqual(
      expect.arrayContaining(
        Array.from({ length: cruiserMove }, (_, i) => ({ x: 5, y: 9 - i })),
      ),
    );
    expect(moves.some((c) => c.x === 5 && c.y === 11)).toBe(false);
    expect(moves.some((c) => c.x === 6 && c.y === 10)).toBe(false);
    const sailed = moveShip(state, "p0-cruiser", { x: 5, y: 9 });
    must(sailed);
    const cruiser = sailed.state.ships.find((s) => s.id === "p0-cruiser");
    expect(cruiser?.bow).toEqual({ x: 5, y: 9 });
    expect(getShipCells(cruiser!)).toEqual([
      { x: 5, y: 9 },
      { x: 5, y: 10 },
    ]);
    const open = place(classicGame(), "p0-cruiser", 5, 8, "N");
    expect(getReachableMoves(open, "p0-cruiser").some((c) => c.x === 5 && c.y === 10)).toBe(true);
    const reversed = moveShip(open, "p0-cruiser", { x: 5, y: 10 });
    must(reversed);
    const backed = reversed.state.ships.find((s) => s.id === "p0-cruiser");
    expect(backed?.heading).toBe("N");
    expect(backed?.bow).toEqual({ x: 5, y: 9 });
    expect(getShipCells(backed!)).toEqual([
      { x: 5, y: 9 },
      { x: 5, y: 10 },
    ]);
  });

  it("refuses a battleship sail that would slide the hull through an island", () => {
    let state = classicGame();
    state = sinkOthers(state, ["p0-battleship"]);
    state = place(state, "p0-battleship", 5, 8, "N");
    const moves = getReachableMoves(state, "p0-battleship");
    expect(moves.some((c) => c.x === 5 && c.y === 7)).toBe(true);
    expect(moves.some((c) => c.x === 5 && c.y === 6)).toBe(true);
    state = place(state, "p0-battleship", 2, 7, "N");
    expect(getReachableMoves(state, "p0-battleship").some((c) => c.x === 2 && c.y === 6)).toBe(false);
    const blocked = moveShip(state, "p0-battleship", { x: 2, y: 6 });
    expect(blocked.ok).toBe(false);
  });

  it("rotates a battleship 90 degrees around its middle tile", () => {
    const state = classicGame();
    expect(canRotate(state, "p0-battleship", "right")).toBe(true);
    const turned = rotateShip(state, "p0-battleship", "right");
    must(turned);
    const battleship = turned.state.ships.find((s) => s.id === "p0-battleship");
    expect(battleship?.heading).toBe("E");
    expect(battleship?.bow).toEqual({ x: 11, y: 9 });
    expect(getShipCells(battleship!)).toEqual([
      { x: 11, y: 9 },
      { x: 10, y: 9 },
      { x: 9, y: 9 },
    ]);
    expect(turned.state.actionsUsed.moved).toBe(true);
  });

  it("blocks a rotation whose destination tiles are occupied", () => {
    let state = classicGame();
    state = place(state, "p0-scout1", 9, 9);
    expect(canRotate(state, "p0-battleship", "right", 1)).toBe(false);
    const blocked = rotateShip(state, "p0-battleship", "right", 1);
    expect(blocked.ok).toBe(false);
  });

  it("allows only one move or turn per turn", () => {
    const first = moveShip(classicGame(), "p0-scout1", { x: 2, y: 10 });
    must(first);
    const second = moveShip(first.state, "p0-cruiser", { x: 5, y: 9 });
    expect(second.ok).toBe(false);
    const turned = rotateShip(first.state, "p0-battleship", "left");
    expect(turned.ok).toBe(false);
  });

  it("undoes a move or 90-degree turn before a shot, and locks undo after firing", () => {
    const moved = moveShip(classicGame(), "p0-scout1", { x: 2, y: 10 });
    must(moved);
    expect(getPlayerView(moved.state, 0).canUndo).toBe(true);
    const undoneMove = undoTurn(moved.state);
    must(undoneMove);
    expect(undoneMove.state.ships.find((ship) => ship.id === "p0-scout1")?.bow).toEqual({ x: 2, y: 11 });
    expect(undoneMove.state.actionsUsed.moved).toBe(false);
    expect(getPlayerView(undoneMove.state, 0).canUndo).toBe(false);

    const turned = rotateShip(classicGame(), "p0-battleship", "right");
    must(turned);
    const undoneTurn = undoTurn(turned.state);
    must(undoneTurn);
    expect(undoneTurn.state.ships.find((ship) => ship.id === "p0-battleship")?.heading).toBe("N");
    expect(undoneTurn.state.ships.find((ship) => ship.id === "p0-battleship")?.bow).toEqual({ x: 10, y: 8 });

    const aimed = moveShip(armedGame(), "p0-scout1", { x: 2, y: 10 });
    must(aimed);
    const shot = fireShot(aimed.state, "p0-battleship", { x: 10, y: 6 });
    must(shot);
    expect(getPlayerView(shot.state, 0).canUndo).toBe(false);
    const blocked = undoTurn(shot.state);
    expect(blocked.ok).toBe(false);

    const ended = endTurn(moved.state);
    must(ended);
    expect(ended.state.undoSnapshot).toBeNull();
    expect(undoTurn(ended.state).ok).toBe(false);
  });

  it("commits a shot and passes the turn in one action", () => {
    const shot = commitFire(armedGame(), "p0-battleship", { x: 10, y: 6 });
    must(shot);
    expect(shot.state.lastShots[0]?.to).toEqual({ x: 10, y: 6 });
    expect(shot.state.activePlayer).toBe(1);
    expect(shot.state.turn).toBe(2);
    expect(shot.state.actionsUsed).toEqual({ moved: false, fired: false });
    expect(shot.state.undoSnapshot).toBeNull();
    expect(shot.state.smokeTrails).toHaveLength(1);

    const applied = applyAction(armedGame(), {
      type: "fire",
      shipId: "p0-battleship",
      target: { x: 10, y: 6 },
    });
    must(applied);
    expect(applied.state.activePlayer).toBe(1);

    const held = applyAction(classicGame(), { type: "holdFire" });
    must(held);
    expect(held.state.activePlayer).toBe(1);
    expect(held.state.smokeTrails).toHaveLength(0);
  });
});

describe("firing", () => {
  it("respects fire range from the closest hull tile and records a miss splash", () => {
    const state = armedGame();
    const tooFar = fireShot(state, "p0-scout1", { x: 2, y: 0 });
    expect(tooFar.ok).toBe(false);
    const shot = fireShot(state, "p0-battleship", { x: 10, y: 6 });
    must(shot);
    expect(shot.state.lastShots[0]?.result).toBe("miss");
    expect(shot.state.events.some((event) => event.text === "SPLASH at K7.")).toBe(true);
    expect(shot.state.smokeTrails).toHaveLength(1);
    expect(shot.state.smokeTrails[0]?.from).toEqual({ x: 10, y: 8 });
    expect(createGame({ seed: 5 }).firstTurnFireAllowed).toBe(true);
    expect(shot.state.smokeTrails[0]?.to).toEqual({ x: 10, y: 6 });
    expect(shot.state.smokeTrails[0]?.path[0]).toEqual({ x: 10, y: 8 });
    expect(shot.state.smokeTrails[0]?.path.at(-1)).toEqual({ x: 10, y: 6 });
  });

  it("applies shared HP damage when any hull tile is hit", () => {
    let state = armedGame();
    state = sinkOthers(state, ["p0-cruiser", "p1-cruiser"]);
    state = place(state, "p0-cruiser", 9, 8, "N");
    state = place(state, "p1-cruiser", 9, 6, "N");
    const hit = fireShot(state, "p0-cruiser", { x: 9, y: 7 });
    must(hit);
    expect(hit.state.lastShots[0]?.result).toBe("hit");
    expect(hit.state.ships.find((s) => s.id === "p1-cruiser")?.hp).toBe(
      (hit.state.ships.find((s) => s.id === "p1-cruiser")?.maxHp ?? 0) - 1,
    );
    expect(hit.state.ships.find((s) => s.id === "p1-cruiser")?.sunk).toBe(false);
    expect(getShipCells(hit.state.ships.find((s) => s.id === "p1-cruiser")!)).toHaveLength(2);
  });

  it("sinks the whole ship when shared HP reaches zero", () => {
    let state = armedGame();
    state = place(state, "p1-scout1", 9, 8);
    const scoutHp = state.ships.find((s) => s.id === "p1-scout1")?.hp ?? 0;
    let current = state;
    let hits = 0;
    while ((current.ships.find((s) => s.id === "p1-scout1")?.hp ?? 0) > 0 && hits < 8) {
      const shot = fireShot(current, "p0-battleship", { x: 9, y: 8 });
      must(shot);
      hits += 1;
      const victim = shot.state.ships.find((s) => s.id === "p1-scout1");
      if (victim?.sunk) {
        expect(shot.state.lastShots[0]?.result).toBe("sink");
        expect(shot.state.lastShots[0]?.damage).toBe(2);
        expect(shot.state.events.some((e) => e.kind === "sink")).toBe(true);
        current = shot.state;
        break;
      }
      expect(victim?.hp).toBe(scoutHp - hits * 2);
      const p2 = endTurn(shot.state);
      must(p2);
      const back = endTurn(p2.state);
      must(back);
      current = back.state;
    }
    expect(current.ships.find((s) => s.id === "p1-scout1")?.sunk).toBe(true);
  });

  it("arcs over islands and still draws a full smoke trail", () => {
    let state = armedGame();
    state = sinkOthers(state, ["p0-battleship"]);
    state = place(state, "p0-battleship", 3, 6, "E");
    const shot = fireShot(state, "p0-battleship", { x: 3, y: 3 });
    must(shot);
    const path = shot.state.smokeTrails[0]?.path ?? [];
    expect(path.some((p) => state.grid[p.y][p.x] === "island")).toBe(true);
    expect(path[0]).toEqual({ x: 3, y: 6 });
    expect(path.at(-1)).toEqual({ x: 3, y: 3 });
  });
});

describe("smoke trails", () => {
  it("remain visible through the opponent turn and expire after it ends", () => {
    const fired = fireShot(armedGame(), "p0-battleship", { x: 10, y: 6 });
    must(fired);
    const p1Ended = endTurn(fired.state);
    must(p1Ended);
    expect(p1Ended.state.smokeTrails).toHaveLength(1);
    const p2View = getPlayerView(p1Ended.state, 1);
    expect(p2View.smokeTrails).toHaveLength(1);
    expect(p2View.smokeTrails[0]?.from).toEqual({ x: 10, y: 8 });

    const p2Ended = endTurn(p1Ended.state);
    must(p2Ended);
    expect(p2Ended.state.smokeTrails).toHaveLength(0);
  });
});

describe("flags", () => {
  it("picks up the enemy flag when any hull tile overlaps it", () => {
    let state = classicGame();
    state = sinkOthers(state, ["p0-cruiser"]);
    state = place(state, "p0-cruiser", 7, 0, "E");
    const flag = state.flags.find((f) => f.owner === 1);
    if (!flag) throw new Error("missing");
    const moved = moveShip(state, "p0-cruiser", { x: 5, y: 0 });
    must(moved);
    const cruiser = moved.state.ships.find((s) => s.id === "p0-cruiser");
    expect(getShipCells(cruiser!).some((c) => c.x === 5 && c.y === 0)).toBe(true);
    expect(cruiser?.carryingFlag).toBe(true);
    expect(moved.state.flags.find((f) => f.owner === 1)?.carriedBy).toBe("p0-cruiser");
  });

  it("wins when any carrier hull tile reaches home", () => {
    let state = classicGame();
    state = sinkOthers(state, ["p0-cruiser"]);
    state = place(state, "p0-cruiser", 6, 9, "N");
    const cruiser = state.ships.find((s) => s.id === "p0-cruiser");
    const flag = state.flags.find((f) => f.owner === 1);
    if (!cruiser || !flag) throw new Error("missing");
    cruiser.carryingFlag = true;
    flag.carriedBy = cruiser.id;
    flag.dropped = false;
    flag.x = cruiser.bow.x;
    flag.y = cruiser.bow.y;
    const moved = moveShip(state, "p0-cruiser", { x: 6, y: 11 });
    must(moved);
    expect(getShipCells(moved.state.ships.find((s) => s.id === "p0-cruiser")!).some((c) => c.x === 6 && c.y === 11)).toBe(
      true,
    );
    expect(moved.state.winner).toBe(0);
    expect(moved.state.winReason).toBe("flag");
  });

  it("drops the flag on the hit tile when the carrier is sunk", () => {
    let state = armedGame();
    state = sinkOthers(state, ["p0-battleship", "p1-cruiser"]);
    state = place(state, "p1-cruiser", 9, 7, "N");
    const carrier = state.ships.find((s) => s.id === "p1-cruiser");
    const flag = state.flags.find((f) => f.owner === 0);
    if (!carrier || !flag) throw new Error("missing");
    carrier.carryingFlag = true;
    carrier.hp = 1;
    flag.carriedBy = carrier.id;
    flag.x = 9;
    flag.y = 7;
    flag.dropped = false;
    const shot = fireShot(state, "p0-battleship", { x: 9, y: 8 });
    must(shot);
    const dropped = shot.state.flags.find((f) => f.owner === 0);
    expect(dropped?.carriedBy).toBeNull();
    expect(dropped?.dropped).toBe(true);
    expect(dropped).toMatchObject({ x: 9, y: 8 });
  });

  it("lets an ally recover a dropped flag and an enemy return it", () => {
    let recover = classicGame();
    recover = place(recover, "p0-scout1", 4, 6);
    const dropped = recover.flags.find((f) => f.owner === 1);
    if (!dropped) throw new Error("missing");
    dropped.dropped = true;
    dropped.x = 4;
    dropped.y = 5;
    const pickup = moveShip(recover, "p0-scout1", { x: 4, y: 5 });
    must(pickup);
    expect(pickup.state.ships.find((s) => s.id === "p0-scout1")?.carryingFlag).toBe(true);

    let ret = classicGame();
    ret = place(ret, "p0-cruiser", 4, 6, "N");
    const azure = ret.flags.find((f) => f.owner === 0);
    if (!azure) throw new Error("missing");
    azure.dropped = true;
    azure.x = 4;
    azure.y = 5;
    const returned = moveShip(ret, "p0-cruiser", { x: 4, y: 5 });
    must(returned);
    const flag = returned.state.flags.find((f) => f.owner === 0);
    expect(flag?.dropped).toBe(false);
    expect(flag).toMatchObject({ x: 6, y: 11 });
  });

  it("reads randomized home bases from state and the player view", () => {
    const state = createGame({ seed: 31 });
    expect(state.flags.find((flag) => flag.owner === 0)?.home).toEqual(state.bases[0]);
    expect(state.flags.find((flag) => flag.owner === 1)?.home).toEqual(state.bases[1]);
    expect(getPlayerView(state, 0).homeBases).toEqual(state.bases);
    expect(state.bases[1]).toEqual({ x: 11 - state.bases[0].x, y: 11 - state.bases[0].y });
  });
});

describe("win conditions", () => {
  it("wins by eliminating all four enemy ships", () => {
    let state = armedGame();
    for (const ship of state.ships.filter((s) => s.owner === 1)) {
      ship.sunk = ship.id !== "p1-scout1";
      ship.hp = ship.sunk ? 0 : 1;
    }
    state = place(state, "p1-scout1", 9, 8);
    const shot = fireShot(state, "p0-battleship", { x: 9, y: 8 });
    must(shot);
    expect(shot.state.winner).toBe(0);
    expect(shot.state.winReason).toBe("elimination");
  });
});

describe("fog of war", () => {
  it("strips hidden enemy ships from getPlayerView", () => {
    const state = classicGame();
    const p2 = getPlayerView(state, 1);
    expect(p2.ships.every((s) => s.owner === 1)).toBe(true);
    expect(p2.ships.find((s) => s.id === "p0-scout1")).toBeUndefined();
    expect(payloadLeaksHiddenShips(state, 1, p2)).toBe(false);
    const vis = visibleTiles(state, 1);
    expect(vis[11][2]).toBe(false);
  });

  it("reveals an enemy ship when any hull tile enters vision", () => {
    let state = classicGame();
    state = sinkOthers(state, ["p0-battleship", "p1-scout1"]);
    state = place(state, "p1-scout1", 9, 4);
    state = place(state, "p0-battleship", 9, 6, "N");
    const p2 = getPlayerView(state, 1);
    expect(p2.ships.some((s) => s.id === "p0-battleship")).toBe(true);
    expect(getShipCells(state.ships.find((s) => s.id === "p0-battleship")!)).toEqual([
      { x: 9, y: 6 },
      { x: 9, y: 7 },
      { x: 9, y: 8 },
    ]);
  });

  it("unions vision around every living hull tile", () => {
    const state = classicGame();
    const vis = visibleTiles(state, 0);
    expect(vis[11][9]).toBe(true);
    expect(vis[9][10]).toBe(true);
    expect(vis[7][10]).toBe(true);
  });
});

describe("late-game actions", () => {
  it("lets a flag carrier move and shoot on a late turn", () => {
    let state = createLateGameScenario();
    const carrier = state.ships.find((ship) => ship.id === "p0-battleship");
    const flag = state.flags.find((item) => item.owner === 1);
    if (!carrier || !flag) throw new Error("missing");
    carrier.carryingFlag = true;
    flag.carriedBy = carrier.id;
    flag.dropped = false;
    flag.x = carrier.bow.x;
    flag.y = carrier.bow.y;
    expect(state.turn).toBeGreaterThanOrEqual(30);
    expect(getReachableMoves(state, "p0-battleship").length).toBeGreaterThan(0);
    expect(getFireableTiles(state, "p0-scout1").length).toBeGreaterThan(0);
    const moved = moveShip(state, "p0-battleship", { x: 6, y: 7 });
    must(moved);
    expect(moved.state.ships.find((ship) => ship.id === "p0-battleship")?.carryingFlag).toBe(true);
    const shot = fireShot(moved.state, "p0-battleship", { x: 6, y: 4 });
    must(shot);
    expect(shot.state.lastShots[0]?.result).not.toBeUndefined();
  });

  it("keeps living ships able to move and shoot after 30 turns and after a sink", () => {
    let state = createGame({ seed: 41 });
    for (let i = 0; i < 32; i++) {
      const owner = state.activePlayer;
      const living = livingShips(state, owner);
      expect(living.length).toBeGreaterThan(0);
      expect(state.actionsUsed).toEqual({ moved: false, fired: false });
      for (const ship of living) {
        const canManeuver =
          getReachableMoves(state, ship.id).length > 0 ||
          canRotate(state, ship.id, "left") ||
          canRotate(state, ship.id, "right");
        expect(canManeuver).toBe(true);
        expect(getFireableTiles(state, ship.id).length).toBeGreaterThan(0);
      }
      const ended = endTurn(state);
      must(ended);
      state = ended.state;
    }
    expect(state.turn).toBe(33);

    const sink = createSinkSelectionScenario();
    const sunk = fireShot(sink, "p1-battleship", { x: 1, y: 6 });
    must(sunk);
    expect(sunk.state.ships.find((ship) => ship.id === "p0-scout1")?.sunk).toBe(true);
    const passed = endTurn(sunk.state);
    must(passed);
    const view = getPlayerView(passed.state, 0);
    expect(view.ships.some((ship) => ship.id === "p0-scout1")).toBe(false);
    expect(getReachableMoves(passed.state, "p0-battleship").length).toBeGreaterThan(0);
    expect(getFireableTiles(passed.state, "p0-battleship").length).toBeGreaterThan(0);
    const throughGhost = moveShip(passed.state, "p0-battleship", { x: 6, y: 8 });
    must(throughGhost);
  });

  it("does not let a sunk hull block occupancy, and still finishes long AI matches", () => {
    let state = classicGame();
    const victim = state.ships.find((ship) => ship.id === "p1-scout1");
    if (!victim) throw new Error("missing");
    victim.bow = { x: 10, y: 6 };
    victim.sunk = true;
    victim.hp = 0;
    const sailed = moveShip(state, "p0-battleship", { x: 10, y: 6 });
    must(sailed);

    const rng = mulberry32(1);
    state = createGame({ seed: 41 });
    let guard = 0;
    while (state.winner === null && state.turn < 36 && guard < 40) {
      guard += 1;
      if (state.turn >= 30 || livingShips(state, state.activePlayer).length <= 2) {
        const living = livingShips(state, state.activePlayer);
        expect(living.some((ship) => getFireableTiles(state, ship.id).length > 0)).toBe(true);
        expect(
          living.some(
            (ship) =>
              getReachableMoves(state, ship.id).length > 0 ||
              canRotate(state, ship.id, "left") ||
              canRotate(state, ship.id, "right"),
          ),
        ).toBe(true);
      }
      state = playAiTurn(state, rng);
    }
    expect(state.winner !== null || state.turn > 30).toBe(true);
  });
});

describe("ai orientation", () => {
  it("plays a deterministic opening on a seeded randomized chart", () => {
    const first = playAiTurn(createGame({ seed: 1000 }), mulberry32(1000));
    const second = playAiTurn(createGame({ seed: 1000 }), mulberry32(1000));
    expect(second.ships.map((ship) => [ship.id, ship.bow, ship.heading, ship.hp])).toEqual(
      first.ships.map((ship) => [ship.id, ship.bow, ship.heading, ship.hp]),
    );
    const afterCrimson = playAiTurn(first, mulberry32(1000));
    expect(afterCrimson.turn).toBe(3);
    expect(afterCrimson.activePlayer).toBe(0);
  });
});

import { describe, expect, it } from "vitest";
import { createGame, mulberry32, playAiTurn, playAiTurnFrames } from "../src/game";

describe("AI turn pacing and completion", () => {
  it("returns readable frames and always finishes the turn or the match", () => {
    for (let seed = 1; seed <= 24; seed++) {
      let state = createGame({ seed });
      const rng = mulberry32(seed * 17);
      for (let turn = 0; turn < 8 && state.winner === null; turn++) {
        if (state.activePlayer === 0) {
          state = playAiTurn(state, rng);
          continue;
        }
        const before = state;
        const frames = playAiTurnFrames(state, rng);
        expect(frames.length).toBeGreaterThan(0);
        const last = frames[frames.length - 1]!;
        expect(last.winner !== null || last.activePlayer !== before.activePlayer || last.turn > before.turn).toBe(
          true,
        );
        state = last;
      }
    }
  });

  it("does not stall when only one ship remains", () => {
    const state = createGame({ seed: 41 });
    for (const ship of state.ships) {
      if (ship.id === "p0-scout1" || ship.id === "p1-battleship") continue;
      ship.sunk = true;
      ship.hp = 0;
    }
    state.activePlayer = 1;
    const next = playAiTurn(state, mulberry32(9));
    expect(next.winner !== null || next.activePlayer === 0).toBe(true);
  });
});

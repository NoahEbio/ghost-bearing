import { describe, expect, it } from "vitest";
import { nextTurnCue, type TurnCueInput } from "../src/client/turnCue";

function input(partial: Partial<TurnCueInput> & Pick<TurnCueInput, "myTurn" | "turn">): TurnCueInput {
  return {
    mode: "online",
    you: 0,
    activePlayer: partial.myTurn ? 0 : 1,
    winner: null,
    ...partial,
  };
}

describe("turn-ready cue", () => {
  it("stays quiet on the first view and on a duplicate sync", () => {
    const first = nextTurnCue(null, input({ myTurn: true, turn: 1 }));
    expect(first.fire).toBe(false);
    const again = nextTurnCue(first.memory, input({ myTurn: true, turn: 1 }));
    expect(again.fire).toBe(false);
  });

  it("fires only when the turn returns from the opponent to you", () => {
    const start = nextTurnCue(null, input({ myTurn: true, turn: 1 }));
    const waiting = nextTurnCue(start.memory, input({ myTurn: false, turn: 2 }));
    expect(waiting.fire).toBe(false);
    const ready = nextTurnCue(waiting.memory, input({ myTurn: true, turn: 3 }));
    expect(ready.fire).toBe(true);
    const duplicate = nextTurnCue(ready.memory, input({ myTurn: true, turn: 3 }));
    expect(duplicate.fire).toBe(false);
  });

  it("does not fire for hot-seat or a finished match", () => {
    const start = nextTurnCue(null, input({ mode: "hotseat", myTurn: false, turn: 2 }));
    const hotseat = nextTurnCue(start.memory, input({ mode: "hotseat", myTurn: true, turn: 3 }));
    expect(hotseat.fire).toBe(false);

    const onlineWait = nextTurnCue(null, input({ myTurn: false, turn: 2 }));
    const finished = nextTurnCue(onlineWait.memory, input({ myTurn: true, turn: 3, winner: 0 }));
    expect(finished.fire).toBe(false);
  });
});

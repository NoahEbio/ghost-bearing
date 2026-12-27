import { describe, expect, it } from "vitest";
import {
  commitFire,
  createDefeatScenario,
  createFinalSinkScenario,
  createSinkSelectionScenario,
  fireShot,
  getPlayerView,
  outcomeReason,
  outcomeTitle,
  payloadLeaksHiddenShips,
  playAiTurn,
  sinkBannerText,
} from "../src/game";
import type { ShotRecord } from "../src/game";

function must<T extends { ok: boolean }>(result: T): asserts result is T & { ok: true } {
  expect(result.ok).toBe(true);
}

describe("sink payload and banners", () => {
  it("records sunk hull metadata on lastShots for both players", () => {
    const state = createSinkSelectionScenario();
    const shot = fireShot(state, "p1-battleship", { x: 1, y: 6 });
    must(shot);
    const record = shot.state.lastShots[0];
    expect(record?.result).toBe("sink");
    expect(record?.sunkClass).toBe("scout");
    expect(record?.sunkShip).toMatchObject({
      id: "p0-scout1",
      name: "Scout 1",
      class: "scout",
      owner: 0,
      bow: { x: 1, y: 6 },
      heading: "N",
      length: 1,
    });
    expect(record?.sunkShip?.hull).toEqual([{ x: 1, y: 6 }]);

    const shooterView = getPlayerView(shot.state, 1);
    const victimView = getPlayerView(shot.state, 0);
    expect(shooterView.lastShots[0]?.sunkShip?.name).toBe("Scout 1");
    expect(victimView.lastShots[0]?.sunkShip?.hull).toEqual([{ x: 1, y: 6 }]);
    expect(shooterView.ships.some((ship) => ship.id === "p0-scout1")).toBe(false);
    expect(payloadLeaksHiddenShips(shot.state, 1, shooterView)).toBe(false);
  });

  it("maps exact shooter and victim banner copy for every boat name", () => {
    const names = ["Battleship", "Cruiser", "Scout 1", "Scout 2"] as const;
    for (const name of names) {
      const shot = {
        shooter: 0,
        shipId: "p0-battleship",
        from: { x: 1, y: 9 },
        to: { x: 1, y: 6 },
        result: "sink",
        damage: 2,
        sunkClass: name.startsWith("Scout") ? "scout" : name === "Cruiser" ? "cruiser" : "battleship",
        sunkShip: {
          id: "victim",
          name,
          class: name.startsWith("Scout") ? "scout" : name === "Cruiser" ? "cruiser" : "battleship",
          slot: name === "Scout 1" ? "scout1" : name === "Scout 2" ? "scout2" : name === "Cruiser" ? "cruiser" : "battleship",
          owner: 1,
          bow: { x: 1, y: 6 },
          heading: "N",
          length: 1,
          hull: [{ x: 1, y: 6 }],
        },
        turn: 4,
      } as ShotRecord;
      expect(sinkBannerText(0, shot)).toBe(`You sunk my ${name}!`);
      expect(sinkBannerText(1, shot)).toBe(`Your ${name} was sunk!`);
    }
    expect(sinkBannerText(0, { ...({} as ShotRecord), result: "hit", sunkShip: null })).toBeNull();
  });

  it("names win and lose overlays from perspective and reason", () => {
    expect(outcomeTitle(0, 0, "ai")).toEqual({ kind: "win", title: "VICTORY!" });
    expect(outcomeTitle(1, 0, "ai")).toEqual({ kind: "lose", title: "DEFEAT" });
    expect(outcomeTitle(0, 1, "online")).toEqual({ kind: "lose", title: "DEFEAT" });
    expect(outcomeTitle(1, 1, "online")).toEqual({ kind: "win", title: "VICTORY!" });
    expect(outcomeTitle(0, 0, "hotseat")).toEqual({ kind: "win", title: "Azure Victory!" });
    expect(outcomeTitle(1, 1, "hotseat")).toEqual({ kind: "win", title: "Crimson Victory!" });
    expect(outcomeReason(0, 0, "elimination", "ai")).toBe("Enemy Fleet Sunk");
    expect(outcomeReason(1, 0, "elimination", "ai")).toBe("Your Fleet Was Sunk");
    expect(outcomeReason(0, 0, "flag", "online")).toBe("Flag Captured");
    expect(outcomeReason(1, 0, "flag", "online")).toBe("Your Flag Was Captured");
    expect(outcomeReason(1, 0, "flag", "hotseat")).toBe("Flag Captured");
  });

  it("lets the final sink win and the AI defeat scenario sink the human scout", () => {
    const win = createFinalSinkScenario();
    const sunk = commitFire(win, "p0-battleship", { x: 1, y: 6 });
    must(sunk);
    expect(sunk.state.winner).toBe(0);
    expect(sunk.state.winReason).toBe("elimination");
    expect(sunk.state.lastShots[0]?.sunkShip?.name).toBe("Scout 1");

    const defeat = playAiTurn(createDefeatScenario());
    expect(defeat.ships.find((ship) => ship.id === "p0-scout1")?.sunk).toBe(true);
    expect(defeat.winner).toBe(1);
    expect(defeat.lastShots[0]?.result).toBe("sink");
    expect(sinkBannerText(0, defeat.lastShots[0])).toBe("Your Scout 1 was sunk!");
  });
});

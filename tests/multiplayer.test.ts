import { afterEach, describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import { startServer } from "../src/server/index";
import { getFireableTiles, getReachableMoves, payloadLeaksHiddenShips } from "../src/game";
import type { Coord, PlayerView } from "../src/game";

interface Inbox {
  ws: WebSocket;
  messages: unknown[];
}

function waitFor(inbox: Inbox, pred: (msg: Record<string, unknown>) => boolean, timeout = 4000) {
  return new Promise<Record<string, unknown>>((resolve, reject) => {
    const start = Date.now();
    const tick = () => {
      for (const raw of inbox.messages) {
        const msg = raw as Record<string, unknown>;
        if (pred(msg)) {
          resolve(msg);
          return;
        }
      }
      if (Date.now() - start > timeout) {
        reject(new Error(`timeout waiting for message: ${JSON.stringify(inbox.messages)}`));
        return;
      }
      setTimeout(tick, 20);
    };
    tick();
  });
}

async function connect(port: number): Promise<Inbox> {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
  const inbox: Inbox = { ws, messages: [] };
  ws.on("message", (data) => inbox.messages.push(JSON.parse(String(data))));
  await new Promise<void>((resolve, reject) => {
    ws.on("open", () => resolve());
    ws.on("error", reject);
  });
  await waitFor(inbox, (m) => m.type === "hello");
  return inbox;
}

describe("online rooms", () => {
  let close: (() => Promise<void>) | undefined;

  afterEach(async () => {
    await close?.();
    close = undefined;
  });

  it("creates and joins a room, validates turns, and never leaks hidden ships", async () => {
    const started = await startServer(0);
    const port = (started.server.address() as { port: number }).port;
    close = () =>
      new Promise((resolve, reject) => {
        for (const client of started.wss.clients) client.terminate();
        started.wss.close();
        started.server.close((err) => (err ? reject(err) : resolve()));
      });

    const p1 = await connect(port);
    p1.ws.send(JSON.stringify({ type: "create" }));
    const created = await waitFor(p1, (m) => m.type === "created");
    const code = String(created.code);
    expect(code).toMatch(/^[A-Z0-9]{6}$/);

    const p2 = await connect(port);
    p2.ws.send(JSON.stringify({ type: "join", code }));
    await waitFor(p2, (m) => m.type === "joined");

    const p1State = await waitFor(p1, (m) => m.type === "state" && Boolean(m.view));
    const p2State = await waitFor(p2, (m) => m.type === "state" && Boolean(m.view));
    const view1 = p1State.view as PlayerView;
    const view2 = p2State.view as PlayerView;

    expect(view1.seed).toBe(view2.seed);
    expect(view1.chartName).toBe(view2.chartName);
    expect(view1.homeBases).toEqual(view2.homeBases);
    expect(view1.ships.some((s) => s.owner === 0)).toBe(true);
    expect(view2.ships.every((s) => s.owner === 1)).toBe(true);
    expect(JSON.stringify(p2State)).not.toContain("p0-scout1");
    expect(JSON.stringify(p2State)).not.toContain("p0-cruiser");
    expect(JSON.stringify(p2State)).not.toContain("p0-battleship");

    const room = started.rooms.get(code);
    expect(room?.state).toBeTruthy();
    if (room?.state) {
      expect(payloadLeaksHiddenShips(room.state, 1, p2State)).toBe(false);
      expect(payloadLeaksHiddenShips(room.state, 0, p1State)).toBe(false);
    }

    p2.ws.send(JSON.stringify({ type: "endTurn" }));
    const turnError = await waitFor(p2, (m) => m.type === "error");
    expect(String(turnError.error)).toMatch(/not your turn/i);

    const live = started.rooms.get(code)?.state;
    expect(live).toBeTruthy();
    if (!live) throw new Error("missing room state");
    const scoutDest = getReachableMoves(live, "p0-scout1")[0] as Coord;
    p1.messages.length = 0;
    p2.messages.length = 0;
    p1.ws.send(JSON.stringify({ type: "move", shipId: "p0-scout1", to: scoutDest }));
    const afterMoveP2 = await waitFor(p2, (m) => m.type === "state");
    expect(payloadLeaksHiddenShips(started.rooms.get(code)!.state!, 1, afterMoveP2)).toBe(false);

    const fireTarget = getFireableTiles(started.rooms.get(code)!.state!, "p0-battleship")[0] as Coord;
    p1.ws.send(JSON.stringify({ type: "fire", shipId: "p0-battleship", target: fireTarget }));

    const p2Turn = await waitFor(
      p2,
      (m) => m.type === "state" && (m.view as PlayerView | undefined)?.activePlayer === 1,
    );
    const p2View = p2Turn.view as PlayerView;
    expect(p2View.smokeTrails.length).toBeGreaterThan(0);
    expect(p2View.smokeTrails[0]?.to).toEqual(fireTarget);
    expect(payloadLeaksHiddenShips(started.rooms.get(code)!.state!, 1, p2Turn)).toBe(false);

    p1.ws.close();
    p2.ws.close();
  });

  it("answers application heartbeats and keeps multi-turn pass-offs in revision order", async () => {
    const started = await startServer(0);
    const port = (started.server.address() as { port: number }).port;
    close = () =>
      new Promise((resolve, reject) => {
        for (const client of started.wss.clients) client.terminate();
        started.wss.close();
        started.server.close((err) => (err ? reject(err) : resolve()));
      });

    const p1 = await connect(port);
    p1.ws.send(JSON.stringify({ type: "create" }));
    const created = await waitFor(p1, (m) => m.type === "created");
    const code = String(created.code);
    const p2 = await connect(port);
    p2.ws.send(JSON.stringify({ type: "join", code }));
    await waitFor(p2, (m) => m.type === "joined");
    await waitFor(p1, (m) => m.type === "state" && Boolean(m.view));

    p1.ws.send(JSON.stringify({ type: "ping" }));
    const pong = await waitFor(p1, (m) => m.type === "pong");
    expect(pong.type).toBe("pong");

    let lastRevision = 0;
    for (const actor of [p1, p2, p1, p2]) {
      actor.messages.length = 0;
      p1.messages.length = 0;
      p2.messages.length = 0;
      actor.ws.send(JSON.stringify({ type: "holdFire" }));
      const p1State = await waitFor(p1, (m) => m.type === "state" && typeof m.revision === "number");
      const p2State = await waitFor(p2, (m) => m.type === "state" && typeof m.revision === "number");
      expect(Number(p1State.revision)).toBeGreaterThan(lastRevision);
      expect(p2State.revision).toBe(p1State.revision);
      lastRevision = Number(p1State.revision);
    }

    const p1View = (await waitFor(p1, (m) => m.type === "state")).view as PlayerView;
    const p2View = (await waitFor(p2, (m) => m.type === "state")).view as PlayerView;
    expect(p1View.turn).toBe(5);
    expect(p1View.activePlayer).toBe(0);
    expect(p2View.activePlayer).toBe(0);

    p1.messages.length = 0;
    p1.ws.send(JSON.stringify({ type: "holdFire" }));
    await waitFor(p1, (m) => m.type === "state" && (m.view as PlayerView).activePlayer === 1);
    p1.messages.length = 0;
    p1.ws.send(JSON.stringify({ type: "holdFire" }));
    const echoed = await waitFor(p1, (m) => m.type === "state");
    expect((echoed.view as PlayerView).activePlayer).toBe(1);

    p1.ws.close();
    p2.ws.close();
  });

  it("validates undo and restores a disconnected captain to the opponent end-turn state", async () => {
    const started = await startServer(0);
    const port = (started.server.address() as { port: number }).port;
    close = () =>
      new Promise((resolve, reject) => {
        for (const client of started.wss.clients) client.terminate();
        started.wss.close();
        started.server.close((err) => (err ? reject(err) : resolve()));
      });

    const p1 = await connect(port);
    p1.ws.send(JSON.stringify({ type: "create" }));
    const created = await waitFor(p1, (m) => m.type === "created");
    const code = String(created.code);
    const p2 = await connect(port);
    p2.ws.send(JSON.stringify({ type: "join", code }));
    const joined = await waitFor(p2, (m) => m.type === "joined");
    const token = String(joined.token);
    await waitFor(p2, (m) => m.type === "state" && Boolean(m.view));

    const startState = started.rooms.get(code)?.state;
    expect(startState).toBeTruthy();
    if (!startState) throw new Error("missing room state");
    const scoutStart = startState.ships.find((ship) => ship.id === "p0-scout1")!.bow;
    const scoutDest = getReachableMoves(startState, "p0-scout1")[0] as Coord;
    p1.messages.length = 0;
    p1.ws.send(JSON.stringify({ type: "move", shipId: "p0-scout1", to: scoutDest }));
    const afterMove = await waitFor(p1, (m) => m.type === "state" && (m.view as PlayerView).canUndo === true);
    expect((afterMove.view as PlayerView).ships.find((ship) => ship.id === "p0-scout1")?.bow).toEqual(scoutDest);

    p1.messages.length = 0;
    p1.ws.send(JSON.stringify({ type: "undo" }));
    const afterUndo = await waitFor(
      p1,
      (m) => m.type === "state" && (m.view as PlayerView).actionsUsed.moved === false,
    );
    expect((afterUndo.view as PlayerView).ships.find((ship) => ship.id === "p0-scout1")?.bow).toEqual(scoutStart);

    p1.ws.send(JSON.stringify({ type: "move", shipId: "p0-scout1", to: scoutDest }));
    await waitFor(p1, (m) => m.type === "state" && (m.view as PlayerView).canUndo === true);
    const beforeShot = started.rooms.get(code)?.revision ?? 0;
    const fireTarget = getFireableTiles(started.rooms.get(code)!.state!, "p0-battleship")[0] as Coord;
    p1.messages.length = 0;
    p2.messages.length = 0;
    p1.ws.send(JSON.stringify({ type: "fire", shipId: "p0-battleship", target: fireTarget }));
    const shotState = await waitFor(p1, (m) => m.type === "state" && (m.view as PlayerView).activePlayer === 1);
    expect(Number(shotState.revision)).toBe(beforeShot + 1);
    expect((shotState.view as PlayerView).activePlayer).toBe(1);
    expect((shotState.view as PlayerView).smokeTrails.length).toBeGreaterThan(0);
    const opponentShot = await waitFor(p2, (m) => m.type === "state" && (m.view as PlayerView).activePlayer === 1);
    expect(opponentShot.revision).toBe(shotState.revision);
    p1.messages.length = 0;
    p1.ws.send(JSON.stringify({ type: "undo" }));
    const undoError = await waitFor(p1, (m) => m.type === "error");
    expect(String(undoError.error)).toMatch(/not your turn|final|undo/i);

    p2.ws.close();
    await new Promise((resolve) => setTimeout(resolve, 40));
    const stranger = await connect(port);
    stranger.ws.send(JSON.stringify({ type: "join", code }));
    const full = await waitFor(stranger, (m) => m.type === "error");
    expect(String(full.error)).toMatch(/full/i);

    const p2b = await connect(port);
    p2b.ws.send(JSON.stringify({ type: "rejoin", code, token }));
    const rejoined = await waitFor(p2b, (m) => m.type === "rejoined");
    expect(rejoined.you).toBe(1);
    const restored = await waitFor(
      p2b,
      (m) => m.type === "state" && (m.view as PlayerView | undefined)?.activePlayer === 1,
    );
    const restoredView = restored.view as PlayerView;
    expect(restoredView.you).toBe(1);
    expect(restoredView.smokeTrails.length).toBeGreaterThan(0);
    expect(payloadLeaksHiddenShips(started.rooms.get(code)!.state!, 1, restored)).toBe(false);

    p1.ws.close();
    p2b.ws.close();
    stranger.ws.close();
  });

  it("keeps both captains seated and starts a fresh chart after both accept rematch", async () => {
    const started = await startServer(0);
    const port = (started.server.address() as { port: number }).port;
    close = () =>
      new Promise((resolve, reject) => {
        for (const client of started.wss.clients) client.terminate();
        started.wss.close();
        started.server.close((err) => (err ? reject(err) : resolve()));
      });

    const health = await fetch(`http://127.0.0.1:${port}/api/health`, {
      headers: { Origin: "https://noahebio.github.io" },
    });
    expect(health.ok).toBe(true);
    expect(health.headers.get("access-control-allow-origin")).toBe("*");

    const p1 = await connect(port);
    p1.ws.send(JSON.stringify({ type: "create" }));
    const created = await waitFor(p1, (m) => m.type === "created");
    const code = String(created.code);
    const p2 = await connect(port);
    p2.ws.send(JSON.stringify({ type: "join", code }));
    await waitFor(p2, (m) => m.type === "joined");
    const opening = await waitFor(p1, (m) => m.type === "state" && Boolean(m.view));
    const openingSeed = (opening.view as PlayerView).seed;

    p1.messages.length = 0;
    p1.ws.send(JSON.stringify({ type: "rematch" }));
    const early = await waitFor(p1, (m) => m.type === "error");
    expect(String(early.error)).toMatch(/underway/i);

    const room = started.rooms.get(code);
    expect(room?.state).toBeTruthy();
    if (!room?.state) throw new Error("missing room state");
    room.state.winner = 0;
    room.state.winReason = "elimination";

    p1.messages.length = 0;
    p2.messages.length = 0;
    p1.ws.send(JSON.stringify({ type: "rematch" }));
    const waiting = await waitFor(p1, (m) => m.type === "state" && m.rematchYou === true);
    expect(waiting.rematchOpponent).toBe(false);
    const opponentSees = await waitFor(p2, (m) => m.type === "state" && m.rematchOpponent === true);
    expect(opponentSees.rematchYou).toBe(false);
    expect((waiting.view as PlayerView).winner).toBe(0);

    p1.messages.length = 0;
    p2.messages.length = 0;
    p2.ws.send(JSON.stringify({ type: "rematch" }));
    const p1Next = await waitFor(
      p1,
      (m) => m.type === "state" && (m.view as PlayerView | undefined)?.winner === null,
    );
    const p2Next = await waitFor(
      p2,
      (m) => m.type === "state" && (m.view as PlayerView | undefined)?.winner === null,
    );
    const view1 = p1Next.view as PlayerView;
    const view2 = p2Next.view as PlayerView;
    expect(view1.seed).toBe(view2.seed);
    expect(view1.seed).not.toBe(openingSeed);
    expect(view1.turn).toBe(1);
    expect(p1Next.rematchYou).toBe(false);
    expect(p2Next.rematchOpponent).toBe(false);
    expect(payloadLeaksHiddenShips(started.rooms.get(code)!.state!, 1, p2Next)).toBe(false);

    p2.ws.close();
    const dropped = await waitFor(p1, (m) => m.type === "state" && m.opponentConnected === false);
    expect(dropped.opponentConnected).toBe(false);

    p1.ws.close();
  });
});

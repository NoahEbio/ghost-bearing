import { afterEach, describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import { startServer } from "../src/server/index";
import { payloadLeaksHiddenShips } from "../src/game";
import type { PlayerView } from "../src/game";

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

    p1.messages.length = 0;
    p2.messages.length = 0;
    p1.ws.send(JSON.stringify({ type: "move", shipId: "p0-scout1", to: { x: 2, y: 9 } }));
    const afterMoveP2 = await waitFor(p2, (m) => m.type === "state");
    expect(JSON.stringify(afterMoveP2)).not.toContain("p0-scout1");

    p1.ws.send(JSON.stringify({ type: "fire", shipId: "p0-battleship", target: { x: 10, y: 6 } }));
    await waitFor(p1, (m) => m.type === "state" && Boolean((m.view as PlayerView | undefined)?.actionsUsed.fired));
    p1.ws.send(JSON.stringify({ type: "endTurn" }));

    const p2Turn = await waitFor(
      p2,
      (m) => m.type === "state" && (m.view as PlayerView | undefined)?.activePlayer === 1,
    );
    const p2View = p2Turn.view as PlayerView;
    expect(p2View.smokeTrails.length).toBeGreaterThan(0);
    expect(p2View.smokeTrails[0]?.from).toEqual({ x: 10, y: 8 });
    expect(JSON.stringify(p2Turn)).not.toContain("p0-scout1");

    p1.ws.close();
    p2.ws.close();
  });
});

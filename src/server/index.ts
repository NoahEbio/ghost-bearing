import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import { WebSocketServer, type WebSocket } from "ws";
import { RoomStore } from "./rooms";
import type { GameAction, PlayerId } from "../game";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const isProd = process.env.NODE_ENV === "production";
const HEARTBEAT_MS = 20_000;

interface ClientMessage {
  type: string;
  code?: string;
  token?: string;
  shipId?: string;
  to?: { x: number; y: number };
  target?: { x: number; y: number };
  direction?: "left" | "right";
  pivotIndex?: number;
  scenario?: string;
}

function allowDebugScenario(): boolean {
  return process.env.NODE_ENV !== "production";
}

interface SocketState {
  id: string;
  roomCode: string | null;
  alive: boolean;
}

export async function startServer(port = PORT) {
  const app = express();
  const server = createServer(app);
  const rooms = new RoomStore();
  const sockets = new Map<WebSocket, SocketState>();

  app.use((req, res, next) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    if (req.method === "OPTIONS") {
      res.status(204).end();
      return;
    }
    next();
  });

  app.get("/api/health", (_req, res) => {
    res.status(200).json({ ok: true, game: "ghost-bearing" });
  });

  if (isProd) {
    const dist = path.resolve(__dirname, "../../dist");
    const sendIndex = (_req: express.Request, res: express.Response) => {
      const html = fs.readFileSync(path.join(dist, "index.html"), "utf8").replace(
        "</head>",
        '    <meta name="ghost-bearing-server" content="node" />\n  </head>',
      );
      res.type("html").send(html);
    };
    app.get(["/", "/index.html"], sendIndex);
    app.use(express.static(dist, { index: false }));
    app.get("/{*splat}", sendIndex);
  } else if (process.env.NODE_ENV !== "test") {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  }

  const wss = new WebSocketServer({ server, path: "/ws" });

  const send = (ws: WebSocket, payload: unknown) => {
    if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(payload));
  };

  const socketById = (id: string): WebSocket | undefined => {
    for (const [ws, meta] of sockets) {
      if (meta.id === id) return ws;
    }
    return undefined;
  };

  const broadcastRoom = (code: string) => {
    const room = rooms.get(code);
    if (!room) return;
    for (const player of [0, 1] as PlayerId[]) {
      const sid = room.players[player];
      if (!sid) continue;
      const ws = socketById(sid);
      if (!ws) continue;
      const view = rooms.viewFor(room, player);
      const payload = {
        type: "state",
        code: room.code,
        you: player,
        token: room.tokens[player] ?? null,
        revision: room.revision,
        waiting: !room.tokens[0] || !room.tokens[1],
        opponentConnected: rooms.opponentConnected(room, player),
        rematchYou: Boolean(room.rematch[player]),
        rematchOpponent: Boolean(room.rematch[player === 0 ? 1 : 0]),
        view,
      };
      rooms.assertFogSafe(room, player, payload);
      send(ws, payload);
    }
  };

  const heartbeat = setInterval(() => {
    for (const [ws, meta] of sockets) {
      if (!meta.alive) {
        ws.terminate();
        continue;
      }
      meta.alive = false;
      if (ws.readyState === ws.OPEN) ws.ping();
    }
  }, HEARTBEAT_MS);

  wss.on("connection", (ws) => {
    const meta: SocketState = { id: randomUUID(), roomCode: null, alive: true };
    sockets.set(ws, meta);
    send(ws, { type: "hello", id: meta.id });

    ws.on("pong", () => {
      meta.alive = true;
    });

    ws.on("message", (raw) => {
      let msg: ClientMessage;
      try {
        msg = JSON.parse(String(raw)) as ClientMessage;
      } catch {
        send(ws, { type: "error", error: "Malformed message." });
        return;
      }

      if (msg.type === "ping") {
        meta.alive = true;
        send(ws, { type: "pong", t: Date.now() });
        return;
      }

      if (msg.type === "create") {
        rooms.leave(meta.id);
        const room = rooms.create(meta.id);
        if (allowDebugScenario() && msg.scenario === "final-sink") {
          room.pendingScenario = "final-sink";
        }
        meta.roomCode = room.code;
        send(ws, { type: "created", code: room.code, you: 0, token: room.tokens[0], revision: room.revision });
        broadcastRoom(room.code);
        return;
      }

      if (msg.type === "join") {
        const code = (msg.code ?? "").trim().toUpperCase();
        if (!/^[A-Z0-9]{6}$/.test(code)) {
          send(ws, { type: "error", error: "Enter a 6-character room code." });
          return;
        }
        rooms.leave(meta.id);
        const joined = rooms.join(code, meta.id);
        if (typeof joined === "string") {
          send(ws, { type: "error", error: joined });
          return;
        }
        meta.roomCode = joined.code;
        send(ws, {
          type: "joined",
          code: joined.code,
          you: 1,
          token: joined.tokens[1],
          revision: joined.revision,
        });
        broadcastRoom(joined.code);
        return;
      }

      if (msg.type === "rejoin") {
        const code = (msg.code ?? "").trim().toUpperCase();
        const token = (msg.token ?? "").trim();
        if (!/^[A-Z0-9]{6}$/.test(code) || !token) {
          send(ws, { type: "error", error: "Rejoin requires a room code and seat token." });
          return;
        }
        const room = rooms.get(code);
        if (!room) {
          send(ws, { type: "error", error: "Room expired." });
          return;
        }
        const seat = rooms.seatForToken(room, token);
        if (seat === null) {
          send(ws, { type: "error", error: "That seat could not be restored." });
          return;
        }
        const previousId = room.players[seat];
        if (previousId && previousId !== meta.id) {
          const previous = socketById(previousId);
          if (previous && previous !== ws) previous.close();
        }
        if (meta.roomCode && meta.roomCode !== room.code) rooms.detach(meta.id);
        const rejoined = rooms.rejoin(code, token, meta.id);
        if (typeof rejoined === "string") {
          send(ws, { type: "error", error: rejoined });
          return;
        }
        meta.roomCode = rejoined.code;
        send(ws, {
          type: "rejoined",
          code: rejoined.code,
          you: seat,
          token,
          revision: rejoined.revision,
        });
        broadcastRoom(rejoined.code);
        return;
      }

      if (msg.type === "sync") {
        if (!meta.roomCode) {
          send(ws, { type: "error", error: "Join a room first." });
          return;
        }
        const room = rooms.get(meta.roomCode);
        if (!room || rooms.playerId(room, meta.id) === null) {
          send(ws, { type: "error", error: "You are not seated in this room." });
          return;
        }
        broadcastRoom(room.code);
        return;
      }

      if (msg.type === "leave") {
        const room = rooms.leave(meta.id);
        meta.roomCode = null;
        if (room && rooms.get(room.code)) broadcastRoom(room.code);
        return;
      }

      if (msg.type === "rematch") {
        if (!meta.roomCode) {
          send(ws, { type: "error", error: "Join a room first." });
          return;
        }
        const room = rooms.get(meta.roomCode);
        if (!room) {
          send(ws, { type: "error", error: "Room expired." });
          return;
        }
        const player = rooms.playerId(room, meta.id);
        if (player === null) {
          send(ws, { type: "error", error: "You are not seated in this room." });
          return;
        }
        const result = rooms.requestRematch(room, player);
        if (!result.ok) {
          send(ws, { type: "error", error: result.error });
          return;
        }
        broadcastRoom(room.code);
        return;
      }

      if (
        msg.type === "move" ||
        msg.type === "rotate" ||
        msg.type === "fire" ||
        msg.type === "endTurn" ||
        msg.type === "holdFire" ||
        msg.type === "undo"
      ) {
        if (!meta.roomCode) {
          send(ws, { type: "error", error: "Join a room first." });
          return;
        }
        const room = rooms.get(meta.roomCode);
        if (!room) {
          send(ws, { type: "error", error: "Room expired." });
          return;
        }
        const player = rooms.playerId(room, meta.id);
        if (player === null) {
          send(ws, { type: "error", error: "You are not seated in this room." });
          return;
        }

        let action: GameAction;
        if (msg.type === "move") {
          if (!msg.shipId || !msg.to) {
            send(ws, { type: "error", error: "Move requires a ship and destination." });
            return;
          }
          action = { type: "move", shipId: msg.shipId, to: msg.to };
        } else if (msg.type === "rotate") {
          if (!msg.shipId || (msg.direction !== "left" && msg.direction !== "right")) {
            send(ws, { type: "error", error: "Rotate requires a ship and a left or right turn." });
            return;
          }
          if (
            msg.pivotIndex !== undefined &&
            (!Number.isInteger(msg.pivotIndex) || msg.pivotIndex < 0 || msg.pivotIndex > 2)
          ) {
            send(ws, { type: "error", error: "Rotate pivot must be a hull tile index." });
            return;
          }
          action = {
            type: "rotate",
            shipId: msg.shipId,
            direction: msg.direction,
            ...(msg.pivotIndex !== undefined ? { pivotIndex: msg.pivotIndex } : {}),
          };
        } else if (msg.type === "fire") {
          if (!msg.shipId || !msg.target) {
            send(ws, { type: "error", error: "Fire requires a ship and target." });
            return;
          }
          action = { type: "fire", shipId: msg.shipId, target: msg.target };
        } else if (msg.type === "undo") {
          action = { type: "undo" };
        } else if (msg.type === "holdFire") {
          action = { type: "holdFire" };
        } else {
          action = { type: "endTurn" };
        }

        const before = room.revision;
        const result = rooms.act(room, player, action);
        if (!result.ok) {
          send(ws, { type: "error", error: result.error });
          return;
        }
        if (room.revision === before) rooms.touch(room);
        broadcastRoom(room.code);
        return;
      }

      send(ws, { type: "error", error: "Unknown command." });
    });

    ws.on("close", () => {
      const room = rooms.detach(meta.id);
      sockets.delete(ws);
      if (room && rooms.get(room.code)) {
        rooms.touch(room);
        broadcastRoom(room.code);
      }
    });
  });

  await new Promise<void>((resolve) => {
    server.listen(port, "0.0.0.0", () => resolve());
  });

  const stopHeartbeat = () => clearInterval(heartbeat);
  server.on("close", stopHeartbeat);
  wss.on("close", stopHeartbeat);

  return { app, server, wss, rooms, port };
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  startServer().then(({ port }) => {
    console.log(`Ghost Bearing listening on http://0.0.0.0:${port}`);
  });
}

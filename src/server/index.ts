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

interface ClientMessage {
  type: string;
  code?: string;
  shipId?: string;
  to?: { x: number; y: number };
  target?: { x: number; y: number };
  direction?: "left" | "right";
}

interface SocketState {
  id: string;
  roomCode: string | null;
}

export async function startServer(port = PORT) {
  const app = express();
  const server = createServer(app);
  const rooms = new RoomStore();
  const sockets = new Map<WebSocket, SocketState>();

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
        waiting: !room.players[0] || !room.players[1],
        view,
      };
      rooms.assertFogSafe(room, player, payload);
      send(ws, payload);
    }
  };

  wss.on("connection", (ws) => {
    const meta: SocketState = { id: randomUUID(), roomCode: null };
    sockets.set(ws, meta);
    send(ws, { type: "hello", id: meta.id });

    ws.on("message", (raw) => {
      let msg: ClientMessage;
      try {
        msg = JSON.parse(String(raw)) as ClientMessage;
      } catch {
        send(ws, { type: "error", error: "Malformed message." });
        return;
      }

      if (msg.type === "create") {
        rooms.leave(meta.id);
        const room = rooms.create(meta.id);
        meta.roomCode = room.code;
        send(ws, { type: "created", code: room.code, you: 0 });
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
        send(ws, { type: "joined", code: joined.code, you: 1 });
        broadcastRoom(joined.code);
        return;
      }

      if (msg.type === "move" || msg.type === "rotate" || msg.type === "fire" || msg.type === "endTurn") {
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
          action = { type: "rotate", shipId: msg.shipId, direction: msg.direction };
        } else if (msg.type === "fire") {
          if (!msg.shipId || !msg.target) {
            send(ws, { type: "error", error: "Fire requires a ship and target." });
            return;
          }
          action = { type: "fire", shipId: msg.shipId, target: msg.target };
        } else {
          action = { type: "endTurn" };
        }

        const result = rooms.act(room, player, action);
        if (!result.ok) {
          send(ws, { type: "error", error: result.error });
          return;
        }
        broadcastRoom(room.code);
        return;
      }

      send(ws, { type: "error", error: "Unknown command." });
    });

    ws.on("close", () => {
      const room = rooms.leave(meta.id);
      sockets.delete(ws);
      if (room && rooms.get(room.code)) broadcastRoom(room.code);
    });
  });

  await new Promise<void>((resolve) => {
    server.listen(port, "0.0.0.0", () => resolve());
  });

  return { app, server, wss, rooms, port };
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  startServer().then(({ port }) => {
    console.log(`Ghost Bearing listening on http://0.0.0.0:${port}`);
  });
}

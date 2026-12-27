import { randomUUID } from "node:crypto";
import { applyAction, createFinalSinkScenario, createGame, getPlayerView, payloadLeaksHiddenShips } from "../game";
import type { GameAction, GameState, PlayerId, PlayerView } from "../game";

export type RoomScenario = "final-sink";

export interface Room {
  code: string;
  state: GameState | null;
  players: Partial<Record<PlayerId, string>>;
  tokens: Partial<Record<PlayerId, string>>;
  revision: number;
  lastTurnEndedBy: PlayerId | null;
  rematch: Partial<Record<PlayerId, boolean>>;
  pendingScenario: RoomScenario | null;
  createdAt: number;
}

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function makeRoomCode(existing: Set<string>): string {
  for (let attempt = 0; attempt < 50; attempt++) {
    let code = "";
    for (let i = 0; i < 6; i++) {
      code += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
    }
    if (!existing.has(code)) return code;
  }
  throw new Error("Unable to allocate a room code");
}

export class RoomStore {
  private rooms = new Map<string, Room>();

  create(playerSocketId: string): Room {
    const code = makeRoomCode(new Set(this.rooms.keys()));
    const room: Room = {
      code,
      state: null,
      players: { 0: playerSocketId },
      tokens: { 0: randomUUID() },
      revision: 1,
      lastTurnEndedBy: null,
      rematch: {},
      pendingScenario: null,
      createdAt: Date.now(),
    };
    this.rooms.set(code, room);
    return room;
  }

  get(code: string): Room | undefined {
    return this.rooms.get(code.toUpperCase());
  }

  join(code: string, playerSocketId: string): Room | string {
    const room = this.get(code);
    if (!room) return "No room with that code.";
    if (room.tokens[1] || room.players[1]) return "That room is already full.";
    if (room.players[0] === playerSocketId) return "You are already in this room.";
    room.players[1] = playerSocketId;
    room.tokens[1] = randomUUID();
    room.state = room.pendingScenario === "final-sink" ? createFinalSinkScenario() : createGame();
    room.pendingScenario = null;
    room.revision += 1;
    room.lastTurnEndedBy = null;
    room.rematch = {};
    return room;
  }

  rejoin(code: string, token: string, playerSocketId: string): Room | string {
    const room = this.get(code);
    if (!room) return "No room with that code.";
    const seat = this.seatForToken(room, token);
    if (seat === null) return "That seat could not be restored.";
    room.players[seat] = playerSocketId;
    room.revision += 1;
    return room;
  }

  seatForToken(room: Room, token: string): PlayerId | null {
    if (room.tokens[0] === token) return 0;
    if (room.tokens[1] === token) return 1;
    return null;
  }

  /** Drop the live socket but keep the seat reserved for a token rejoin. */
  detach(playerSocketId: string): Room | undefined {
    for (const room of this.rooms.values()) {
      if (room.players[0] === playerSocketId || room.players[1] === playerSocketId) {
        if (room.players[0] === playerSocketId) delete room.players[0];
        if (room.players[1] === playerSocketId) delete room.players[1];
        return room;
      }
    }
    return undefined;
  }

  leave(playerSocketId: string): Room | undefined {
    for (const room of this.rooms.values()) {
      const seat = this.playerId(room, playerSocketId);
      if (seat === null) continue;
      delete room.players[seat];
      delete room.tokens[seat];
      if (!room.tokens[0] && !room.tokens[1]) this.rooms.delete(room.code);
      return room;
    }
    return undefined;
  }

  playerId(room: Room, socketId: string): PlayerId | null {
    if (room.players[0] === socketId) return 0;
    if (room.players[1] === socketId) return 1;
    return null;
  }

  viewFor(room: Room, player: PlayerId): PlayerView | null {
    if (!room.state) return null;
    return getPlayerView(room.state, player);
  }

  requestRematch(room: Room, player: PlayerId): { ok: true } | { ok: false; error: string } {
    if (!room.state) return { ok: false, error: "Waiting for the other captain." };
    if (room.state.winner === null) return { ok: false, error: "The battle is still underway." };
    if (!room.tokens[0] || !room.tokens[1]) return { ok: false, error: "Both captains must still be seated." };
    room.rematch[player] = true;
    if (room.rematch[0] && room.rematch[1]) {
      room.state = createGame();
      room.rematch = {};
      room.lastTurnEndedBy = null;
    }
    room.revision += 1;
    return { ok: true };
  }

  opponentConnected(room: Room, player: PlayerId): boolean {
    const other: PlayerId = player === 0 ? 1 : 0;
    return Boolean(room.players[other]);
  }

  act(room: Room, player: PlayerId, action: GameAction): { ok: true } | { ok: false; error: string } {
    if (!room.state) return { ok: false, error: "Waiting for the other captain." };
    if (room.state.winner !== null) return { ok: false, error: "The battle is already over." };
    const endsTurn = action.type === "endTurn" || action.type === "holdFire" || action.type === "fire";
    if (endsTurn && room.state.activePlayer !== player) {
      if (room.lastTurnEndedBy === player) return { ok: true };
      return { ok: false, error: "It is not your turn." };
    }
    if (room.state.activePlayer !== player) return { ok: false, error: "It is not your turn." };
    const result = applyAction(room.state, action);
    if (!result.ok) return result;
    room.state = result.state;
    room.revision += 1;
    if (endsTurn && room.state.activePlayer !== player) room.lastTurnEndedBy = player;
    else room.lastTurnEndedBy = null;
    return { ok: true };
  }

  touch(room: Room): void {
    room.revision += 1;
  }

  assertFogSafe(room: Room, player: PlayerId, payload: unknown): void {
    if (!room.state) return;
    if (payloadLeaksHiddenShips(room.state, player, payload)) {
      throw new Error("Fog-of-war leak detected");
    }
  }
}

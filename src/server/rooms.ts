import { applyAction, createGame, getPlayerView, payloadLeaksHiddenShips } from "../game";
import type { GameAction, GameState, PlayerId, PlayerView } from "../game";

export interface RoomPlayer {
  id: string;
  player: PlayerId;
}

export interface Room {
  code: string;
  state: GameState | null;
  players: Partial<Record<PlayerId, string>>;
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
    if (room.players[1]) return "That room is already full.";
    if (room.players[0] === playerSocketId) return "You are already in this room.";
    room.players[1] = playerSocketId;
    room.state = createGame();
    return room;
  }

  leave(playerSocketId: string): Room | undefined {
    for (const room of this.rooms.values()) {
      if (room.players[0] === playerSocketId || room.players[1] === playerSocketId) {
        if (room.players[0] === playerSocketId) delete room.players[0];
        if (room.players[1] === playerSocketId) delete room.players[1];
        if (!room.players[0] && !room.players[1]) this.rooms.delete(room.code);
        return room;
      }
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

  act(room: Room, player: PlayerId, action: GameAction): { ok: true } | { ok: false; error: string } {
    if (!room.state) return { ok: false, error: "Waiting for the other captain." };
    if (room.state.winner !== null) return { ok: false, error: "The battle is already over." };
    if (room.state.activePlayer !== player) return { ok: false, error: "It is not your turn." };
    const result = applyAction(room.state, action);
    if (!result.ok) return result;
    room.state = result.state;
    return { ok: true };
  }

  assertFogSafe(room: Room, player: PlayerId, payload: unknown): void {
    if (!room.state) return;
    if (payloadLeaksHiddenShips(room.state, player, payload)) {
      throw new Error("Fog-of-war leak detected");
    }
  }
}

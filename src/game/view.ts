import { cloneCoord } from "./geometry";
import { livingShips, shipVisibleTo, visibleTiles } from "./engine";
import type {
  Flag,
  GameState,
  PlayerId,
  PlayerView,
  PublicFlag,
  PublicShip,
  Ship,
} from "./types";

function toPublicShip(ship: Ship): PublicShip {
  return {
    id: ship.id,
    owner: ship.owner,
    slot: ship.slot,
    name: ship.name,
    class: ship.class,
    hp: ship.hp,
    maxHp: ship.maxHp,
    bow: cloneCoord(ship.bow),
    heading: ship.heading,
    length: ship.length,
    move: ship.move,
    vision: ship.vision,
    fireRange: ship.fireRange,
    damage: ship.damage,
    carryingFlag: ship.carryingFlag,
  };
}

function carrierOf(state: GameState, flag: Flag): Ship | undefined {
  if (!flag.carriedBy) return undefined;
  return state.ships.find((s) => s.id === flag.carriedBy && !s.sunk);
}

function flagVisibleTo(
  state: GameState,
  flag: Flag,
  player: PlayerId,
  visible: boolean[][],
): boolean {
  const carrier = carrierOf(state, flag);
  if (carrier) {
    if (carrier.owner === player) return true;
    return shipVisibleTo(carrier, visible);
  }
  if (flag.owner === player) return true;
  if (!flag.dropped && flag.x === flag.home.x && flag.y === flag.home.y) return true;
  return visible[flag.y]?.[flag.x] === true;
}

function toPublicFlag(
  state: GameState,
  flag: Flag,
  player: PlayerId,
  visible: boolean[][],
): PublicFlag {
  const seen = flagVisibleTo(state, flag, player, visible);
  if (!seen) {
    const missingFromBase = Boolean(flag.carriedBy) || flag.dropped;
    return {
      owner: flag.owner,
      status: missingFromBase ? "unknown" : "base",
      x: missingFromBase ? null : flag.home.x,
      y: missingFromBase ? null : flag.home.y,
      carriedBy: null,
      home: cloneCoord(flag.home),
    };
  }

  let status: PublicFlag["status"] = "base";
  if (flag.carriedBy) status = "carried";
  else if (flag.dropped) status = "dropped";

  const carrier = carrierOf(state, flag);
  const carrierKnown =
    carrier !== undefined && (carrier.owner === player || shipVisibleTo(carrier, visible));

  return {
    owner: flag.owner,
    status,
    x: flag.x,
    y: flag.y,
    carriedBy: carrierKnown ? flag.carriedBy : null,
    home: cloneCoord(flag.home),
  };
}

/**
 * Strict fog-of-war projection. Hidden enemy ships are omitted entirely so a
 * client never receives their coordinates. Used by hot-seat, AI, and the server.
 */
export function getPlayerView(state: GameState, player: PlayerId): PlayerView {
  const visible = visibleTiles(state, player);
  const ships: PublicShip[] = [];

  for (const ship of livingShips(state)) {
    if (ship.owner === player || shipVisibleTo(ship, visible)) {
      ships.push(toPublicShip(ship));
    }
  }

  return {
    you: player,
    seed: state.seed,
    chartName: state.chartName,
    grid: state.grid.map((row) => [...row]),
    visible,
    ships,
    flags: state.flags.map((flag) => toPublicFlag(state, flag, player, visible)),
    smokeTrails: state.smokeTrails.map((trail) => structuredClone(trail)),
    lastShots: state.lastShots.map((shot) => structuredClone(shot)),
    events: state.events
      .filter((event) => event.public || event.actor === player)
      .map((event) => ({ ...event })),
    turn: state.turn,
    activePlayer: state.activePlayer,
    actionsUsed: { ...state.actionsUsed },
    winner: state.winner,
    winReason: state.winReason,
    homeBases: [cloneCoord(state.bases[0]), cloneCoord(state.bases[1])],
    firstTurnFireAllowed: state.firstTurnFireAllowed,
    canUndo:
      state.activePlayer === player &&
      state.winner === null &&
      Boolean(state.undoSnapshot) &&
      state.actionsUsed.moved &&
      !state.actionsUsed.fired,
  };
}

/** True if a serialized payload leaks a living enemy ship that is outside vision. */
export function payloadLeaksHiddenShips(
  state: GameState,
  player: PlayerId,
  payload: unknown,
): boolean {
  const visible = visibleTiles(state, player);
  const json = JSON.stringify(payload);
  const enemy: PlayerId = player === 0 ? 1 : 0;
  for (const ship of livingShips(state, enemy)) {
    if (shipVisibleTo(ship, visible)) continue;
    if (json.includes(`"id":"${ship.id}"`) || json.includes(`"id": "${ship.id}"`)) {
      return true;
    }
  }
  return false;
}

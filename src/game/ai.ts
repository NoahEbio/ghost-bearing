import { HOME_BASES, otherPlayer } from "./constants";
import { chebyshev } from "./geometry";
import {
  canFireThisTurn,
  cloneState,
  createGame,
  endTurn,
  fireShot,
  getReachableMoves,
  moveShip,
} from "./engine";
import { getPlayerView } from "./view";
import type { Coord, GameState, PlayerId, PlayerView, PublicShip, WinReason } from "./types";

export interface Rng {
  next(): number;
}

export function mulberry32(seed: number): Rng {
  let t = seed >>> 0;
  return {
    next() {
      t += 0x6d2b79f5;
      let r = Math.imul(t ^ (t >>> 15), 1 | t);
      r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
      return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
    },
  };
}

function ownShips(view: PlayerView): PublicShip[] {
  return view.ships.filter((s) => s.owner === view.you);
}

function enemyShips(view: PlayerView): PublicShip[] {
  return view.ships.filter((s) => s.owner !== view.you);
}

function byClass(view: PlayerView, shipClass: PublicShip["class"]): PublicShip | undefined {
  return ownShips(view).find((s) => s.class === shipClass);
}

function legalMovesFromView(state: GameState, view: PlayerView, ship: PublicShip): Coord[] {
  const ghost = cloneState(state);
  ghost.ships = ghost.ships.filter(
    (s) => s.owner === view.you || view.ships.some((v) => v.id === s.id),
  );
  return getReachableMoves(ghost, ship.id);
}

function closestMove(moves: Coord[], target: Coord, rng?: Rng): Coord | null {
  if (moves.length === 0) return null;
  let bestDist = Number.POSITIVE_INFINITY;
  const best: Coord[] = [];
  for (const move of moves) {
    const dist = chebyshev(move, target);
    if (dist < bestDist) {
      bestDist = dist;
      best.length = 0;
      best.push(move);
    } else if (dist === bestDist) {
      best.push(move);
    }
  }
  if (!rng) return best[0] ?? null;
  return best[Math.floor(rng.next() * best.length)] ?? null;
}

function flagTarget(view: PlayerView, owner: PlayerId): Coord {
  const flag = view.flags.find((f) => f.owner === owner);
  if (flag && flag.x !== null && flag.y !== null) return { x: flag.x, y: flag.y };
  return HOME_BASES[owner];
}

function canShoot(ship: PublicShip, target: Coord): boolean {
  return chebyshev(ship, target) <= ship.fireRange && !(ship.x === target.x && ship.y === target.y);
}

function flagCovered(view: PlayerView, flag: Coord): boolean {
  return enemyShips(view).some((s) => canShoot(s, flag));
}

function chooseMove(state: GameState, view: PlayerView, rng: Rng): { shipId: string; to: Coord } | null {
  const enemy = otherPlayer(view.you);
  const ships = ownShips(view);
  const foes = enemyShips(view);
  const ownFlag = view.flags.find((f) => f.owner === view.you);
  const enemyFlagPos = flagTarget(view, enemy);

  const carrier = ships.find((s) => s.carryingFlag);
  if (carrier) {
    const step = closestMove(legalMovesFromView(state, view, carrier), HOME_BASES[view.you], rng);
    if (step) return { shipId: carrier.id, to: step };
  }

  const enemyCarrier = foes.find((s) => s.carryingFlag);
  if (enemyCarrier) {
    const hunter =
      ships
        .filter((s) => s.id !== carrier?.id)
        .sort((a, b) => chebyshev(a, enemyCarrier) - chebyshev(b, enemyCarrier))[0] ?? ships[0];
    if (hunter) {
      const step = closestMove(legalMovesFromView(state, view, hunter), enemyCarrier, rng);
      if (step) return { shipId: hunter.id, to: step };
    }
  }

  if (ownFlag && (ownFlag.status === "dropped" || ownFlag.status === "unknown" || ownFlag.status === "carried")) {
    const recover = byClass(view, "cruiser") ?? byClass(view, "scout") ?? byClass(view, "battleship");
    if (recover) {
      const dest = flagTarget(view, view.you);
      const step = closestMove(legalMovesFromView(state, view, recover), dest, rng);
      if (step) return { shipId: recover.id, to: step };
    }
  }

  const scout = byClass(view, "scout");
  if (scout) {
    const moves = legalMovesFromView(state, view, scout);
    const grab = moves.find((m) => m.x === enemyFlagPos.x && m.y === enemyFlagPos.y);
    if (grab && (scout.hp >= 3 || !flagCovered(view, enemyFlagPos))) {
      return { shipId: scout.id, to: grab };
    }
    if (view.turn >= 4 || foes.some((s) => s.class === "battleship" && s.hp <= 2) || rng.next() < 0.35) {
      const jitter = moves.filter((m) => chebyshev(m, enemyFlagPos) <= chebyshev(scout, enemyFlagPos));
      const pool = jitter.length > 0 ? jitter : moves;
      const step = rng.next() < 0.25 ? pool[Math.floor(rng.next() * pool.length)] : closestMove(pool, enemyFlagPos, rng);
      if (step) return { shipId: scout.id, to: step };
    } else {
      const hold = { x: rng.next() < 0.5 ? 1 : 10, y: view.you === 0 ? 8 : 3 };
      const step = closestMove(moves, hold, rng);
      if (step) return { shipId: scout.id, to: step };
    }
  }

  const threat =
    foes.find((s) => s.class === "battleship") ??
    foes.find((s) => s.class === "cruiser") ??
    foes[0];

  const cruiser = byClass(view, "cruiser");
  if (cruiser) {
    const scoutAlive = Boolean(byClass(view, "scout"));
    const dest = !scoutAlive
      ? enemyFlagPos
      : threat
        ? { x: threat.x, y: threat.y }
        : { x: HOME_BASES[enemy].x, y: view.you === 0 ? 3 : 8 };
    const step = closestMove(legalMovesFromView(state, view, cruiser), dest, rng);
    if (step) return { shipId: cruiser.id, to: step };
  }

  const battleship = byClass(view, "battleship");
  if (battleship) {
    const smoke = view.smokeTrails.find((t) => t.shooter !== view.you);
    const dest = threat
      ? { x: threat.x, y: threat.y }
      : smoke
        ? smoke.from
        : { x: HOME_BASES[enemy].x, y: view.you === 0 ? 5 : 6 };
    const step = closestMove(legalMovesFromView(state, view, battleship), dest, rng);
    if (step) return { shipId: battleship.id, to: step };
  }

  for (const ship of ships) {
    const moves = legalMovesFromView(state, view, ship);
    if (moves.length > 0) return { shipId: ship.id, to: moves[Math.floor(rng.next() * moves.length)] };
  }
  return null;
}

function chooseShot(view: PlayerView): { shipId: string; target: Coord } | null {
  const shooters = ownShips(view);
  const foes = [...enemyShips(view)].sort((a, b) => {
    const score = (s: PublicShip) =>
      (s.carryingFlag ? 120 : 0) +
      (s.class === "battleship" ? 30 : 0) +
      (s.class === "scout" ? 12 : 0) +
      (s.maxHp - s.hp) * 8;
    return score(b) - score(a);
  });

  for (const foe of foes) {
    const options = shooters.filter((s) => canShoot(s, foe)).sort((a, b) => b.damage - a.damage);
    if (options[0]) return { shipId: options[0].id, target: { x: foe.x, y: foe.y } };
  }

  for (const trail of view.smokeTrails) {
    if (trail.shooter === view.you) continue;
    const options = shooters.filter((s) => canShoot(s, trail.from)).sort((a, b) => b.damage - a.damage);
    if (options[0]) return { shipId: options[0].id, target: { ...trail.from } };
  }
  return null;
}

function tryMove(state: GameState, shipId: string, to: Coord): GameState {
  const result = moveShip(state, shipId, to);
  return result.ok ? result.state : state;
}

function tryFire(state: GameState, shipId: string, target: Coord): GameState {
  const result = fireShot(state, shipId, target);
  return result.ok ? result.state : state;
}

export function playAiTurn(state: GameState, rng: Rng = mulberry32(Date.now())): GameState {
  if (state.winner !== null) return state;
  const player = state.activePlayer;
  let current = state;

  const actMove = () => {
    if (current.actionsUsed.moved || current.winner !== null) return;
    const view = getPlayerView(current, player);
    const move = chooseMove(current, view, rng);
    if (move) current = tryMove(current, move.shipId, move.to);
  };
  const actFire = () => {
    if (!canFireThisTurn(current) || current.winner !== null) return;
    const view = getPlayerView(current, player);
    const shot = chooseShot(view);
    if (shot) current = tryFire(current, shot.shipId, shot.target);
  };

  const view = getPlayerView(current, player);
  if (ownShips(view).some((s) => s.carryingFlag)) {
    actMove();
    actFire();
  } else {
    actFire();
    actMove();
    if (!current.actionsUsed.fired) actFire();
  }

  if (current.winner !== null) return current;
  const ended = endTurn(current);
  return ended.ok ? ended.state : current;
}

export interface MatchResult {
  winner: PlayerId | null;
  winReason: WinReason | null;
  turns: number;
  smokeShots: number;
  smokeCounterHits: number;
  draws: boolean;
}

export function playMatch(options: {
  seed: number;
  maxTurns?: number;
  firstTurnFireAllowed?: boolean;
}): MatchResult {
  const rng = mulberry32(options.seed);
  const maxTurns = options.maxTurns ?? 180;
  let state = createGame({ firstTurnFireAllowed: options.firstTurnFireAllowed ?? true });
  let smokeShots = 0;
  let smokeCounterHits = 0;

  while (state.winner === null && state.turn <= maxTurns) {
    const beforeTrails = state.smokeTrails.filter((t) => t.shooter !== state.activePlayer);
    const actor = state.activePlayer;
    state = playAiTurn(state, rng);

    for (const shot of state.lastShots.filter((s) => s.shooter === actor)) {
      const usedSmoke = beforeTrails.some(
        (trail) =>
          (trail.from.x === shot.to.x && trail.from.y === shot.to.y) ||
          trail.path.some((p) => p.x === shot.to.x && p.y === shot.to.y) ||
          chebyshev(shot.to, trail.from) <= 1,
      );
      if (beforeTrails.length > 0) smokeShots += 1;
      if (usedSmoke && (shot.result === "hit" || shot.result === "sink")) smokeCounterHits += 1;
    }
  }

  return {
    winner: state.winner,
    winReason: state.winReason,
    turns: state.winner === null ? maxTurns : state.turn,
    smokeShots,
    smokeCounterHits,
    draws: state.winner === null,
  };
}

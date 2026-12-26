import { GRID_SIZE, HOME_BASES, otherPlayer } from "./constants";
import {
  canFireThisTurn,
  canRotate,
  cloneState,
  createGame,
  endTurn,
  fireShot,
  getReachableMoves,
  moveShip,
  rotateShip,
} from "./engine";
import { getShipCells, hullDistance, shipsHullDistance } from "./hull";
import { getPlayerView } from "./view";
import type {
  Coord,
  GameState,
  Heading,
  PlayerId,
  PlayerView,
  PublicShip,
  TurnDirection,
  WinReason,
} from "./types";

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

type AiAction =
  | { type: "move"; shipId: string; to: Coord }
  | { type: "rotate"; shipId: string; direction: TurnDirection };

type TurnStep = AiAction | { type: "fire"; shipId: string; target: Coord };

const HEADING_FLIP: Record<Heading, Heading> = { N: "S", S: "N", E: "W", W: "E" };

function rotateCoord(coord: Coord): Coord {
  return { x: GRID_SIZE - 1 - coord.x, y: GRID_SIZE - 1 - coord.y };
}

/**
 * Crimson acts on the same chart rotated 180 degrees, so both fleets can use
 * the Azure-facing policy. Turn numbers are shifted onto Azure's clock:
 * Crimson's first action is global turn 2, which becomes oriented turn 1.
 */
function orientForActiveFleet(state: GameState): GameState {
  if (state.activePlayer === 0) return state;
  const next = cloneState(state);
  next.grid = state.grid.map((row, y) =>
    row.map((_, x) => state.grid[GRID_SIZE - 1 - y][GRID_SIZE - 1 - x]),
  );
  for (const ship of next.ships) {
    ship.owner = otherPlayer(ship.owner);
    ship.bow = rotateCoord(ship.bow);
    ship.heading = HEADING_FLIP[ship.heading];
  }
  const classOrder = { scout: 0, cruiser: 1, battleship: 2 };
  next.ships.sort((a, b) => a.owner - b.owner || classOrder[a.class] - classOrder[b.class]);
  for (const flag of next.flags) {
    flag.owner = otherPlayer(flag.owner);
    flag.home = rotateCoord(flag.home);
    const rotated = rotateCoord({ x: flag.x, y: flag.y });
    flag.x = rotated.x;
    flag.y = rotated.y;
  }
  next.flags.sort((a, b) => a.owner - b.owner);
  for (const trail of next.smokeTrails) {
    trail.shooter = otherPlayer(trail.shooter);
    trail.from = rotateCoord(trail.from);
    trail.to = rotateCoord(trail.to);
    trail.path = trail.path.map(rotateCoord);
  }
  for (const shot of next.lastShots) {
    shot.shooter = otherPlayer(shot.shooter);
    shot.from = rotateCoord(shot.from);
    shot.to = rotateCoord(shot.to);
  }
  next.activePlayer = 0;
  next.turn = state.turn - 1;
  if (next.winner !== null) next.winner = otherPlayer(next.winner);
  return next;
}

function mirrorStep(step: TurnStep): TurnStep {
  if (step.type === "move") return { ...step, to: rotateCoord(step.to) };
  if (step.type === "fire") return { ...step, target: rotateCoord(step.target) };
  return step;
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

function ghostState(state: GameState, view: PlayerView): GameState {
  const ghost = cloneState(state);
  ghost.ships = ghost.ships.filter(
    (s) => s.owner === view.you || view.ships.some((v) => v.id === s.id),
  );
  return ghost;
}

function flagTarget(view: PlayerView, owner: PlayerId): Coord {
  const flag = view.flags.find((f) => f.owner === owner);
  if (flag && flag.x !== null && flag.y !== null) return { x: flag.x, y: flag.y };
  return HOME_BASES[owner];
}

function canShoot(ship: PublicShip, target: Coord): boolean {
  return hullDistance(ship, target) <= ship.fireRange && hullDistance(ship, target) > 0;
}

function flagCovered(view: PlayerView, flag: Coord): boolean {
  return enemyShips(view).some((s) => canShoot(s, flag));
}

function headingToward(from: Coord, to: Coord): Heading {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  if (Math.abs(dx) > Math.abs(dy)) return dx > 0 ? "E" : "W";
  if (dy === 0) return dx >= 0 ? "E" : "W";
  return dy > 0 ? "S" : "N";
}

function turnToward(heading: Heading, desired: Heading): TurnDirection | null {
  const order: Heading[] = ["N", "E", "S", "W"];
  const delta = (order.indexOf(desired) - order.indexOf(heading) + 4) % 4;
  if (delta === 0) return null;
  if (delta === 3) return "left";
  return "right";
}

function poseAfter(ship: PublicShip, action: AiAction, ghost: GameState): PublicShip {
  const next = structuredClone(ship);
  if (action.type === "move") {
    next.bow = { ...action.to };
    if (ship.length === 1) {
      const dx = action.to.x - ship.bow.x;
      const dy = action.to.y - ship.bow.y;
      if (dx === 1) next.heading = "E";
      else if (dx === -1) next.heading = "W";
      else if (dy === 1) next.heading = "S";
      else if (dy === -1) next.heading = "N";
    }
    return next;
  }
  const live = ghost.ships.find((s) => s.id === ship.id);
  if (!live) return next;
  const result = rotateShip(
    { ...ghost, activePlayer: ship.owner, actionsUsed: { moved: false, fired: false }, winner: null },
    ship.id,
    action.direction,
  );
  if (!result.ok) return next;
  const rotated = result.state.ships.find((s) => s.id === ship.id);
  if (!rotated) return next;
  next.bow = { ...rotated.bow };
  next.heading = rotated.heading;
  return next;
}

function hullManhattan(ship: PublicShip, target: Coord): number {
  return Math.min(
    ...getShipCells(ship).map((cell) => Math.abs(cell.x - target.x) + Math.abs(cell.y - target.y)),
  );
}

function scorePose(ship: PublicShip, dest: Coord, home: Coord | null): number {
  const cells = getShipCells(ship);
  if (home && cells.some((c) => c.x === home.x && c.y === home.y)) return -1000;
  if (cells.some((c) => c.x === dest.x && c.y === dest.y)) return -500;
  return hullDistance(ship, dest) * 32 + hullManhattan(ship, dest);
}

function legalActions(state: GameState, view: PlayerView, ship: PublicShip): AiAction[] {
  const ghost = ghostState(state, view);
  const actions: AiAction[] = getReachableMoves(ghost, ship.id).map((to) => ({
    type: "move" as const,
    shipId: ship.id,
    to,
  }));
  if (ship.length > 1) {
    for (const direction of ["left", "right"] as TurnDirection[]) {
      if (canRotate(ghost, ship.id, direction)) {
        actions.push({ type: "rotate", shipId: ship.id, direction });
      }
    }
  }
  return actions;
}

function chooseActionFor(
  state: GameState,
  view: PlayerView,
  ship: PublicShip,
  dest: Coord,
  rng: Rng,
  home: Coord | null = null,
): AiAction | null {
  const ghost = ghostState(state, view);
  const actions = legalActions(state, view, ship);
  if (actions.length === 0) return null;
  const currentDist = scorePose(ship, dest, home);
  let bestSail: AiAction | null = null;
  let bestSailScore = currentDist;
  let sailTouchesDest = false;
  for (const action of actions) {
    if (action.type !== "move") continue;
    const posed = poseAfter(ship, action, ghost);
    const score = scorePose(posed, dest, home);
    if (score <= -500) sailTouchesDest = true;
    if (score < bestSailScore) {
      bestSailScore = score;
      bestSail = action;
    }
  }

  if (ship.length > 1 && bestSail && !sailTouchesDest) {
    const posed = poseAfter(ship, bestSail, ghost);
    const lateral =
      ship.heading === "N" || ship.heading === "S"
        ? Math.abs(dest.x - ship.bow.x)
        : Math.abs(dest.y - ship.bow.y);
    const ghostAfter = cloneState(ghost);
    const live = ghostAfter.ships.find((s) => s.id === ship.id);
    if (live) {
      live.bow = { ...posed.bow };
      live.heading = posed.heading;
    }
    const canTurnAfter =
      canRotate(ghostAfter, ship.id, "left") || canRotate(ghostAfter, ship.id, "right");
    if (lateral > 1 && !canTurnAfter && (canRotate(ghost, ship.id, "left") || canRotate(ghost, ship.id, "right"))) {
      bestSail = null;
    }
  }

  if (bestSail) return bestSail;

  if (ship.length > 1) {
    const desired = headingToward(ship.bow, dest);
    const preferred = turnToward(ship.heading, desired);
    if (preferred) {
      const turn = actions.find((action) => action.type === "rotate" && action.direction === preferred);
      if (turn) return turn;
    }
    const other = actions.find((action) => action.type === "rotate");
    if (other) return other;
  }

  const fallback = actions.filter((action) => action.type === "move");
  if (fallback.length === 0) return null;
  return fallback[Math.floor(rng.next() * fallback.length)] ?? null;
}

function chooseMove(state: GameState, view: PlayerView, rng: Rng): AiAction | null {
  const enemy = otherPlayer(view.you);
  const ships = ownShips(view);
  const foes = enemyShips(view);
  const ownFlag = view.flags.find((f) => f.owner === view.you);
  const enemyFlagPos = flagTarget(view, enemy);

  const carrier = ships.find((s) => s.carryingFlag);
  if (carrier) {
    const action = chooseActionFor(state, view, carrier, HOME_BASES[view.you], rng, HOME_BASES[view.you]);
    if (action) return action;
  }

  const enemyCarrier = foes.find((s) => s.carryingFlag);
  if (enemyCarrier) {
    const hunter =
      ships
        .filter((s) => s.id !== carrier?.id)
        .sort((a, b) => shipsHullDistance(a, enemyCarrier) - shipsHullDistance(b, enemyCarrier))[0] ??
      ships[0];
    if (hunter) {
      const action = chooseActionFor(state, view, hunter, enemyCarrier.bow, rng);
      if (action) return action;
    }
  }

  if (ownFlag && (ownFlag.status === "dropped" || ownFlag.status === "unknown" || ownFlag.status === "carried")) {
    const recover = byClass(view, "cruiser") ?? byClass(view, "scout") ?? byClass(view, "battleship");
    if (recover) {
      const action = chooseActionFor(state, view, recover, flagTarget(view, view.you), rng);
      if (action) return action;
    }
  }

  const smoke = view.smokeTrails.find((t) => t.shooter !== view.you);
  const hunt = smoke?.from ?? HOME_BASES[enemy];
  const threat =
    foes.find((s) => s.class === "battleship") ??
    foes.find((s) => s.class === "cruiser") ??
    foes[0];

  const scout = byClass(view, "scout");
  if (scout) {
    const ghost = ghostState(state, view);
    const moves = getReachableMoves(ghost, scout.id);
    const grab = moves.find((m) => m.x === enemyFlagPos.x && m.y === enemyFlagPos.y);
    if (grab && (scout.hp >= 2 || !flagCovered(view, enemyFlagPos))) {
      return { type: "move", shipId: scout.id, to: grab };
    }
    const enemyScout = foes.find((s) => s.class === "scout");
    if (enemyScout && hullDistance(scout, enemyScout.bow) <= 4) {
      const huntScout = chooseActionFor(state, view, scout, enemyScout.bow, rng);
      if (huntScout) return huntScout;
    }
    const action = chooseActionFor(state, view, scout, enemyFlagPos, rng);
    if (action && (view.turn >= 4 || scout.hp <= 3 || rng.next() < 0.4)) return action;
  }

  const cruiser = byClass(view, "cruiser");
  if (cruiser) {
    const scoutAlive = Boolean(byClass(view, "scout"));
    const dest = !scoutAlive || cruiser.carryingFlag
      ? enemyFlagPos
      : threat
        ? threat.bow
        : hunt;
    const action = chooseActionFor(
      state,
      view,
      cruiser,
      dest,
      rng,
      cruiser.carryingFlag ? HOME_BASES[view.you] : null,
    );
    if (action) return action;
  }

  const battleship = byClass(view, "battleship");
  if (battleship) {
    const dest = threat ? threat.bow : hunt;
    const action = chooseActionFor(state, view, battleship, dest, rng);
    if (action) return action;
  }

  if (scout) {
    const action = chooseActionFor(state, view, scout, enemyFlagPos, rng);
    if (action) return action;
  }

  for (const ship of ships) {
    const actions = legalActions(state, view, ship);
    if (actions.length > 0) return actions[Math.floor(rng.next() * actions.length)] ?? null;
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
    const cells = getShipCells(foe);
    const options = shooters
      .filter((s) => cells.some((cell) => canShoot(s, cell)))
      .sort((a, b) => b.damage - a.damage);
    if (options[0]) {
      const shooter = options[0];
      const target =
        cells
          .filter((cell) => canShoot(shooter, cell))
          .sort((a, b) => hullDistance(shooter, a) - hullDistance(shooter, b))[0] ?? foe.bow;
      return { shipId: shooter.id, target: { ...target } };
    }
  }

  for (const trail of view.smokeTrails) {
    if (trail.shooter === view.you) continue;
    const options = shooters.filter((s) => canShoot(s, trail.from)).sort((a, b) => b.damage - a.damage);
    if (options[0]) return { shipId: options[0].id, target: { ...trail.from } };
  }
  return null;
}

function tryAction(state: GameState, action: AiAction): GameState {
  const result =
    action.type === "move"
      ? moveShip(state, action.shipId, action.to)
      : rotateShip(state, action.shipId, action.direction);
  return result.ok ? result.state : state;
}

function tryFire(state: GameState, shipId: string, target: Coord): GameState {
  const result = fireShot(state, shipId, target);
  return result.ok ? result.state : state;
}

function planAiTurn(state: GameState, rng: Rng): TurnStep[] {
  const player = state.activePlayer;
  let current = state;
  const steps: TurnStep[] = [];

  const actMove = () => {
    if (current.actionsUsed.moved || current.winner !== null) return;
    const view = getPlayerView(current, player);
    const ranked: AiAction[] = [];
    const preferred = chooseMove(current, view, rng);
    if (preferred) ranked.push(preferred);
    for (const ship of ownShips(view)) {
      for (const action of legalActions(current, view, ship)) ranked.push(action);
    }
    for (const action of ranked) {
      const next = tryAction(current, action);
      if (next !== current) {
        current = next;
        steps.push(action);
        return;
      }
    }
  };
  const actFire = () => {
    if (!canFireThisTurn(current) || current.winner !== null) return;
    const view = getPlayerView(current, player);
    const shot = chooseShot(view);
    if (!shot) return;
    const next = tryFire(current, shot.shipId, shot.target);
    if (next !== current) {
      current = next;
      steps.push({ type: "fire", shipId: shot.shipId, target: shot.target });
    }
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
  return steps;
}

function applyTurnStep(state: GameState, step: TurnStep): GameState {
  if (step.type === "fire") return tryFire(state, step.shipId, step.target);
  return tryAction(state, step);
}

export function playAiTurn(state: GameState, rng: Rng = mulberry32(Date.now())): GameState {
  if (state.winner !== null) return state;
  const oriented = state.activePlayer === 1;
  const board = oriented ? orientForActiveFleet(state) : state;
  const steps = planAiTurn(board, rng).map((step) => (oriented ? mirrorStep(step) : step));
  let current = state;
  for (const step of steps) current = applyTurnStep(current, step);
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
          hullDistance({ bow: shot.to, heading: "N", length: 1 }, trail.from) <= 1,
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

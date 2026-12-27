import { GRID_SIZE, otherPlayer } from "./constants";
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
import { getShipCells, hullDistance, planSail, shipsHullDistance } from "./hull";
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
  const slotOrder = { scout1: 0, scout2: 1, cruiser: 2, battleship: 3 };
  next.ships.sort((a, b) => a.owner - b.owner || slotOrder[a.slot] - slotOrder[b.slot]);
  for (const flag of next.flags) {
    flag.owner = otherPlayer(flag.owner);
    flag.home = rotateCoord(flag.home);
    const rotated = rotateCoord({ x: flag.x, y: flag.y });
    flag.x = rotated.x;
    flag.y = rotated.y;
  }
  next.flags.sort((a, b) => a.owner - b.owner);
  next.bases = [rotateCoord(state.bases[1]), rotateCoord(state.bases[0])];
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
    if (shot.sunkShip) {
      shot.sunkShip.owner = otherPlayer(shot.sunkShip.owner);
      shot.sunkShip.bow = rotateCoord(shot.sunkShip.bow);
      shot.sunkShip.heading = HEADING_FLIP[shot.sunkShip.heading];
      shot.sunkShip.hull = shot.sunkShip.hull.map(rotateCoord);
    }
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

function bySlot(view: PlayerView, slot: PublicShip["slot"]): PublicShip | undefined {
  return ownShips(view).find((s) => s.slot === slot);
}

function scouts(view: PlayerView): PublicShip[] {
  return ownShips(view).filter((s) => s.class === "scout");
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
  return view.homeBases[owner];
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
    if (ship.length === 1) {
      next.bow = { ...action.to };
      const dx = action.to.x - ship.bow.x;
      const dy = action.to.y - ship.bow.y;
      if (dx === 1) next.heading = "E";
      else if (dx === -1) next.heading = "W";
      else if (dy === 1) next.heading = "S";
      else if (dy === -1) next.heading = "N";
    } else {
      const plan = planSail(ship, action.to, ship.move);
      if (plan) next.bow = { ...plan.bow };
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

function reversesLastTurn(state: GameState, ship: PublicShip, direction: TurnDirection): boolean {
  for (let i = state.events.length - 1; i >= 0; i--) {
    const event = state.events[i];
    if (!event || event.actor !== ship.owner || !event.text.includes(ship.name)) continue;
    if (event.kind !== "rotate") return false;
    if (event.text.includes("turned left")) return direction === "right";
    if (event.text.includes("turned right")) return direction === "left";
    return false;
  }
  return false;
}

function pickBestSail(actions: AiAction[], ship: PublicShip, dest: Coord, home: Coord | null, ghost: GameState): AiAction | null {
  let best: AiAction | null = null;
  let bestScore = Number.POSITIVE_INFINITY;
  for (const action of actions) {
    if (action.type !== "move") continue;
    const score = scorePose(poseAfter(ship, action, ghost), dest, home);
    if (score < bestScore) {
      bestScore = score;
      best = action;
    }
  }
  return best;
}

function routeHull(
  state: GameState,
  view: PlayerView,
  ship: PublicShip,
  dest: Coord,
  home: Coord | null,
): AiAction | null {
  const ghost = ghostState(state, view);
  ghost.activePlayer = ship.owner;
  ghost.actionsUsed = { moved: false, fired: false };
  ghost.winner = null;
  const startScore = scorePose(ship, dest, home);
  if (startScore <= -500) return null;

  interface Node {
    pose: PublicShip;
    first: AiAction | null;
  }
  const keyOf = (pose: PublicShip) => `${pose.bow.x},${pose.bow.y},${pose.heading}`;
  const queue: Node[] = [{ pose: ship, first: null }];
  const seen = new Set<string>([keyOf(ship)]);
  let best: { score: number; first: AiAction | null } = { score: startScore, first: null };
  let steps = 0;

  while (queue.length > 0 && steps < 280) {
    const node = queue.shift();
    if (!node) break;
    steps += 1;
    const board = cloneState(ghost);
    const live = board.ships.find((item) => item.id === ship.id);
    if (!live) break;
    live.bow = { ...node.pose.bow };
    live.heading = node.pose.heading;
    board.actionsUsed = { moved: false, fired: false };
    board.activePlayer = ship.owner;
    board.winner = null;

    for (const to of getReachableMoves(board, ship.id)) {
      const moved = moveShip(board, ship.id, to);
      if (!moved.ok) continue;
      const posed = moved.state.ships.find((item) => item.id === ship.id);
      if (!posed) continue;
      const key = keyOf(posed);
      if (seen.has(key)) continue;
      seen.add(key);
      const first = node.first ?? { type: "move" as const, shipId: ship.id, to };
      const score = scorePose(posed, dest, home);
      if (score < best.score) best = { score, first };
      if (score <= -500) return first;
      queue.push({
        pose: { ...node.pose, bow: { ...posed.bow }, heading: posed.heading },
        first,
      });
    }

    if (ship.length > 1) {
      for (const direction of ["left", "right"] as TurnDirection[]) {
        if (!canRotate(board, ship.id, direction)) continue;
        const turned = rotateShip(board, ship.id, direction);
        if (!turned.ok) continue;
        const posed = turned.state.ships.find((item) => item.id === ship.id);
        if (!posed) continue;
        const key = keyOf(posed);
        if (seen.has(key)) continue;
        seen.add(key);
        const first = node.first ?? { type: "rotate" as const, shipId: ship.id, direction };
        const score = scorePose(posed, dest, home);
        if (score < best.score) best = { score, first };
        if (score <= -500) return first;
        queue.push({
          pose: { ...node.pose, bow: { ...posed.bow }, heading: posed.heading },
          first,
        });
      }
    }
  }

  return best.first && best.score < startScore ? best.first : null;
}

function chooseActionFor(
  state: GameState,
  view: PlayerView,
  ship: PublicShip,
  dest: Coord,
  _rng: Rng,
  home: Coord | null = null,
): AiAction | null {
  const goal = nearestSea(view, dest);
  if (ship.length > 1) {
    const routed = routeHull(state, view, ship, goal, home);
    if (routed) return routed;
  }
  const ghost = ghostState(state, view);
  const actions = legalActions(state, view, ship);
  if (actions.length === 0) return null;
  const currentDist = scorePose(ship, goal, home);
  if (currentDist <= -500) return null;
  let bestSail: AiAction | null = null;
  let bestSailScore = currentDist;
  let sailTouchesDest = false;
  for (const action of actions) {
    if (action.type !== "move") continue;
    const posed = poseAfter(ship, action, ghost);
    const score = scorePose(posed, goal, home);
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
        ? Math.abs(goal.x - ship.bow.x)
        : Math.abs(goal.y - ship.bow.y);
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
    const desired = headingToward(ship.bow, goal);
    const preferred = turnToward(ship.heading, desired);
    const turn =
      (preferred
        ? actions.find((action) => action.type === "rotate" && action.direction === preferred)
        : undefined) ?? actions.find((action) => action.type === "rotate");
    if (turn && turn.type === "rotate") {
      const sail = pickBestSail(actions, ship, goal, home, ghost);
      if (sail && reversesLastTurn(state, ship, turn.direction)) return sail;
      return turn;
    }
  }

  const fallback = actions.filter((action) => action.type === "move");
  if (fallback.length === 0) return null;
  let bestFallback: AiAction | null = null;
  let bestFallbackScore = Number.POSITIVE_INFINITY;
  for (const action of fallback) {
    const posed = poseAfter(ship, action, ghost);
    const score = scorePose(posed, goal, home);
    if (score < bestFallbackScore) {
      bestFallbackScore = score;
      bestFallback = action;
    }
  }
  if (bestFallback && bestFallbackScore < currentDist) return bestFallback;
  return null;
}

const SEARCH_WAYPOINTS: Coord[] = [
  { x: 5, y: 4 },
  { x: 6, y: 7 },
  { x: 2, y: 6 },
  { x: 9, y: 5 },
  { x: 4, y: 7 },
  { x: 7, y: 4 },
];

function nearestSea(view: PlayerView, dest: Coord): Coord {
  if (view.grid[dest.y]?.[dest.x] === "sea") return dest;
  let best = dest;
  let bestDist = Number.POSITIVE_INFINITY;
  for (let y = 0; y < view.grid.length; y++) {
    for (let x = 0; x < view.grid[y].length; x++) {
      if (view.grid[y][x] !== "sea") continue;
      const dist = Math.abs(x - dest.x) + Math.abs(y - dest.y);
      if (dist < bestDist) {
        bestDist = dist;
        best = { x, y };
      }
    }
  }
  return best;
}

function searchWaypoint(view: PlayerView): Coord {
  const raw = SEARCH_WAYPOINTS[Math.floor(view.turn / 4) % SEARCH_WAYPOINTS.length] ?? { x: 5, y: 4 };
  return nearestSea(view, raw);
}

function occupiesTile(ship: PublicShip, tile: Coord): boolean {
  return getShipCells(ship).some((cell) => cell.x === tile.x && cell.y === tile.y);
}

function clearTile(
  state: GameState,
  view: PlayerView,
  tile: Coord,
  exceptId: string | null,
): AiAction | null {
  const blocker = ownShips(view).find((ship) => ship.id !== exceptId && occupiesTile(ship, tile));
  if (!blocker) return null;
  const ghost = ghostState(state, view);
  for (const action of legalActions(state, view, blocker)) {
    const posed = poseAfter(blocker, action, ghost);
    if (!occupiesTile(posed, tile)) return action;
  }
  return null;
}

function nearestShip(ships: PublicShip[], dest: Coord): PublicShip | undefined {
  return [...ships].sort((a, b) => hullDistance(a, dest) - hullDistance(b, dest))[0];
}

function chooseMove(state: GameState, view: PlayerView, rng: Rng): AiAction | null {
  const enemy = otherPlayer(view.you);
  const ships = ownShips(view);
  const foes = enemyShips(view);
  const ownFlag = view.flags.find((f) => f.owner === view.you);
  const enemyFlag = view.flags.find((f) => f.owner === enemy);
  const enemyFlagPos = flagTarget(view, enemy);
  const home = view.homeBases[view.you];
  const smoke = view.smokeTrails.find((t) => t.shooter !== view.you);
  const hunt = smoke?.from ?? searchWaypoint(view);

  const carrier = ships.find((s) => s.carryingFlag);
  if (carrier) {
    const cleared = clearTile(state, view, home, carrier.id);
    if (cleared) return cleared;
    const action = chooseActionFor(state, view, carrier, home, rng, home);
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

  if (ownFlag && ownFlag.status === "dropped" && ownFlag.x !== null && ownFlag.y !== null) {
    const recover = nearestShip(
      ships.filter((s) => s.id !== carrier?.id),
      { x: ownFlag.x, y: ownFlag.y },
    );
    if (recover) {
      const action = chooseActionFor(state, view, recover, { x: ownFlag.x, y: ownFlag.y }, rng);
      if (action) return action;
    }
  }

  if (ownFlag && (ownFlag.status === "unknown" || ownFlag.status === "carried") && !enemyCarrier) {
    const cleared = clearTile(state, view, home, null);
    if (cleared && ships.some((s) => hullDistance(s, home) <= 2)) return cleared;
    const hunter = nearestShip(
      ships.filter((s) => s.id !== carrier?.id),
      hunt,
    );
    if (hunter) {
      const action = chooseActionFor(state, view, hunter, hunt, rng);
      if (action) return action;
    }
  }

  if (enemyFlag?.status === "dropped") {
    const retriever =
      [...scouts(view), byClass(view, "cruiser"), byClass(view, "battleship")].find(
        (ship) => ship && ship.id !== carrier?.id && ship.hp >= 2,
      ) ??
      ships.find((ship) => ship.id !== carrier?.id);
    if (retriever) {
      const action = chooseActionFor(state, view, retriever, flagTarget(view, enemy), rng);
      if (action) return action;
    }
  }

  const threat =
    foes.find((s) => s.class === "battleship") ??
    foes.find((s) => s.class === "cruiser") ??
    foes[0];

  const scout = bySlot(view, "scout1") ?? scouts(view)[0];
  const wing = bySlot(view, "scout2") ?? scouts(view)[1];
  if (scout && scout.id !== carrier?.id) {
    const ghost = ghostState(state, view);
    const moves = getReachableMoves(ghost, scout.id);
    const grab = moves.find((m) => m.x === enemyFlagPos.x && m.y === enemyFlagPos.y);
    if (grab && scout.hp >= 2 && !flagCovered(view, enemyFlagPos)) {
      return { type: "move", shipId: scout.id, to: grab };
    }
    const enemyScout = foes.find((s) => s.class === "scout");
    if (enemyScout && hullDistance(scout, enemyScout.bow) <= 4) {
      const huntScout = chooseActionFor(state, view, scout, enemyScout.bow, rng);
      if (huntScout) return huntScout;
    }
    const action = chooseActionFor(state, view, scout, enemyFlagPos, rng);
    if (action && (view.turn >= 4 || scout.hp < scout.maxHp || rng.next() < 0.4)) return action;
  }
  if (wing && wing.id !== carrier?.id) {
    const enemyScout = foes.find((s) => s.class === "scout");
    const dest = enemyScout ? enemyScout.bow : hunt;
    const action = chooseActionFor(state, view, wing, dest, rng);
    if (action && (view.turn >= 3 || rng.next() < 0.55)) return action;
  }

  const cruiser = byClass(view, "cruiser");
  if (cruiser && cruiser.id !== carrier?.id) {
    const scoutAlive = scouts(view).length > 0;
    const dest = !scoutAlive ? enemyFlagPos : threat ? threat.bow : hunt;
    const action = chooseActionFor(state, view, cruiser, dest, rng);
    if (action) return action;
  }

  const battleship = byClass(view, "battleship");
  if (battleship && battleship.id !== carrier?.id) {
    const enemyHome = view.homeBases[enemy];
    const dest = threat ? threat.bow : smoke ? smoke.from : enemyHome;
    const action = chooseActionFor(state, view, battleship, dest, rng);
    if (action) return action;
  }

  for (const remaining of ships.filter((ship) => ship.id !== carrier?.id)) {
    const action = chooseActionFor(state, view, remaining, threat ? threat.bow : hunt, rng);
    if (action) return action;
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

export function playAiTurnFrames(state: GameState, rng: Rng = mulberry32(Date.now())): GameState[] {
  if (state.winner !== null) return [];
  const oriented = state.activePlayer === 1;
  const board = oriented ? orientForActiveFleet(state) : state;
  const steps = planAiTurn(board, rng).map((step) => (oriented ? mirrorStep(step) : step));
  const frames: GameState[] = [];
  let current = state;
  for (const step of steps) {
    current = applyTurnStep(current, step);
    frames.push(current);
    if (current.winner !== null) return frames;
  }
  const ended = endTurn(current);
  frames.push(ended.ok ? ended.state : current);
  return frames;
}

export function playAiTurn(state: GameState, rng: Rng = mulberry32(Date.now())): GameState {
  const frames = playAiTurnFrames(state, rng);
  return frames[frames.length - 1] ?? state;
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
  let state = createGame({ seed: options.seed, firstTurnFireAllowed: options.firstTurnFireAllowed ?? true });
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

import { FLEET_ROSTER, SHIP_LENGTH, SHIP_STATS, otherPlayer, shipId } from "./constants";
import { freshSeed, generateChart } from "./chart";
import {
  chebyshev,
  cloneCoord,
  formatGridLabel,
  inBounds,
  linePath,
  sameCoord,
} from "./geometry";
import {
  closestHullTile,
  getShipCells,
  headingFromStep,
  hullDistance,
  chooseRotation,
  isValidPivotIndex,
  planSail,
  shipOccupies,
  stepCoord,
} from "./hull";
import { isIsland } from "./map";
import type {
  ActionResult,
  Coord,
  Flag,
  GameEvent,
  GameState,
  Heading,
  PlayerId,
  Ship,
  ShotRecord,
  TurnDirection,
} from "./types";

export interface CreateGameOptions {
  firstTurnFireAllowed?: boolean;
  seed?: number;
}

const CARDINAL: Coord[] = [
  { x: 0, y: -1 },
  { x: 1, y: 0 },
  { x: 0, y: 1 },
  { x: -1, y: 0 },
];

export function cloneState(state: GameState): GameState {
  return structuredClone(state);
}

export function createGame(options: CreateGameOptions | number = {}): GameState {
  const normalized = typeof options === "number" ? { seed: options } : options;
  const chart = generateChart(normalized.seed ?? freshSeed());
  const ships: Ship[] = [];
  for (const owner of [0, 1] as PlayerId[]) {
    for (const member of FLEET_ROSTER) {
      const stats = SHIP_STATS[member.class];
      const pose = chart.spawns[owner][member.slot];
      ships.push({
        id: shipId(owner, member.slot),
        owner,
        slot: member.slot,
        name: member.name,
        class: member.class,
        hp: stats.hp,
        maxHp: stats.hp,
        bow: cloneCoord(pose.bow),
        heading: pose.heading,
        length: SHIP_LENGTH[member.class],
        move: stats.move,
        vision: stats.vision,
        fireRange: stats.fireRange,
        damage: stats.damage,
        carryingFlag: false,
        sunk: false,
      });
    }
  }

  const flags: Flag[] = [
    {
      owner: 0,
      x: chart.bases[0].x,
      y: chart.bases[0].y,
      home: cloneCoord(chart.bases[0]),
      carriedBy: null,
      dropped: false,
    },
    {
      owner: 1,
      x: chart.bases[1].x,
      y: chart.bases[1].y,
      home: cloneCoord(chart.bases[1]),
      carriedBy: null,
      dropped: false,
    },
  ];

  const state: GameState = {
    seed: chart.seed,
    chartName: chart.name,
    bases: [cloneCoord(chart.bases[0]), cloneCoord(chart.bases[1])],
    grid: chart.grid,
    ships,
    flags,
    smokeTrails: [],
    lastShots: [],
    events: [],
    turn: 1,
    activePlayer: 0,
    actionsUsed: { moved: false, fired: false },
    winner: null,
    winReason: null,
    firstTurnFireAllowed: normalized.firstTurnFireAllowed ?? true,
    undoSnapshot: null,
  };

  for (const ship of ships) {
    if (!hullFits(state, ship, ship.bow, ship.heading, ship.id)) {
      throw new Error(`Starting pose for ${ship.id} is blocked`);
    }
  }
  return state;
}

export function livingShips(state: GameState, owner?: PlayerId): Ship[] {
  return state.ships.filter((s) => !s.sunk && (owner === undefined || s.owner === owner));
}

export function shipAt(state: GameState, x: number, y: number): Ship | undefined {
  return livingShips(state).find((s) => shipOccupies(s, { x, y }));
}

export function getShip(state: GameState, id: string): Ship | undefined {
  return state.ships.find((s) => s.id === id);
}

function pushEvent(state: GameState, event: Omit<GameEvent, "turn">): void {
  state.events.push({ ...event, turn: state.turn });
}

function occupied(state: GameState, x: number, y: number, ignoreId?: string): boolean {
  return livingShips(state).some((s) => s.id !== ignoreId && shipOccupies(s, { x, y }));
}

function hullFits(
  state: GameState,
  ship: Ship,
  bow: Coord,
  heading: Heading,
  ignoreId?: string,
): boolean {
  const cells = getShipCells({ bow, heading, length: ship.length });
  for (const cell of cells) {
    if (!inBounds(cell)) return false;
    if (isIsland(state.grid, cell.x, cell.y)) return false;
    if (occupied(state, cell.x, cell.y, ignoreId ?? ship.id)) return false;
  }
  return true;
}

export function canFireThisTurn(state: GameState): boolean {
  if (state.actionsUsed.fired) return false;
  if (!state.firstTurnFireAllowed && state.turn === 1) return false;
  return true;
}

function scoutPath(
  state: GameState,
  ship: Ship,
  to: Coord,
): { path: Coord[]; heading: Heading } | null {
  if (sameCoord(ship.bow, to)) return null;
  const startKey = `${ship.bow.x},${ship.bow.y}`;
  const visited = new Map<string, { dist: number; prev: string | null; heading: Heading }>();
  const queue: Coord[] = [cloneCoord(ship.bow)];
  visited.set(startKey, { dist: 0, prev: null, heading: ship.heading });

  while (queue.length > 0) {
    const current = queue.shift();
    if (!current) break;
    const currentKey = `${current.x},${current.y}`;
    const currentMeta = visited.get(currentKey);
    if (!currentMeta || currentMeta.dist >= ship.move) continue;
    for (const delta of CARDINAL) {
      const next = { x: current.x + delta.x, y: current.y + delta.y };
      const key = `${next.x},${next.y}`;
      if (visited.has(key)) continue;
      if (!inBounds(next)) continue;
      if (isIsland(state.grid, next.x, next.y)) continue;
      if (occupied(state, next.x, next.y, ship.id)) continue;
      const heading = headingFromStep(current, next);
      if (!heading) continue;
      visited.set(key, { dist: currentMeta.dist + 1, prev: currentKey, heading });
      queue.push(next);
    }
  }

  const goal = visited.get(`${to.x},${to.y}`);
  if (!goal || goal.dist === 0) return null;
  const path: Coord[] = [];
  let cursor: string | null = `${to.x},${to.y}`;
  while (cursor && cursor !== startKey) {
    const [x, y] = cursor.split(",").map(Number);
    path.push({ x, y });
    cursor = visited.get(cursor)?.prev ?? null;
  }
  path.reverse();
  return { path, heading: goal.heading };
}

function sailFits(state: GameState, ship: Ship, to: Coord): boolean {
  const plan = planSail(ship, to, ship.move);
  if (!plan) return false;
  let bow = cloneCoord(ship.bow);
  for (let i = 0; i < plan.steps; i++) {
    bow = stepCoord(bow, ship.heading, plan.dir);
    if (!hullFits(state, ship, bow, ship.heading, ship.id)) return false;
  }
  return sameCoord(bow, plan.bow);
}

export function getReachableMoves(state: GameState, shipIdValue: string): Coord[] {
  const ship = getShip(state, shipIdValue);
  if (!ship || ship.sunk) return [];

  if (ship.length === 1) {
    const reachable: Coord[] = [];
    for (let y = 0; y < state.grid.length; y++) {
      for (let x = 0; x < state.grid[y].length; x++) {
        if (scoutPath(state, ship, { x, y })) reachable.push({ x, y });
      }
    }
    return reachable;
  }

  const reachable: Coord[] = [];
  for (const dir of [1, -1] as const) {
    for (let steps = 1; steps <= ship.move; steps++) {
      const to =
        dir === 1
          ? stepCoord(ship.bow, ship.heading, steps)
          : stepCoord(getShipCells(ship)[ship.length - 1], ship.heading, -steps);
      if (!sailFits(state, ship, to)) break;
      reachable.push(to);
    }
  }
  return reachable;
}

export function canRotate(
  state: GameState,
  shipIdValue: string,
  direction: TurnDirection,
  pivotIndexChoice?: number,
): boolean {
  const ship = getShip(state, shipIdValue);
  if (!ship || ship.sunk || ship.length === 1) return false;
  if (pivotIndexChoice !== undefined && !isValidPivotIndex(ship.length, pivotIndexChoice)) return false;
  return (
    chooseRotation(
      ship,
      direction,
      (pose) => hullFits(state, ship, pose.bow, pose.heading, ship.id),
      pivotIndexChoice,
    ) !== null
  );
}

export function getFireableTiles(state: GameState, shipIdValue: string): Coord[] {
  const ship = getShip(state, shipIdValue);
  if (!ship || ship.sunk) return [];
  const tiles: Coord[] = [];
  for (let y = 0; y < state.grid.length; y++) {
    for (let x = 0; x < state.grid[y].length; x++) {
      const target = { x, y };
      if (shipOccupies(ship, target)) continue;
      if (hullDistance(ship, target) > ship.fireRange) continue;
      const occupant = shipAt(state, x, y);
      if (occupant && occupant.owner === ship.owner) continue;
      tiles.push(target);
    }
  }
  return tiles;
}

function syncCarriedFlag(state: GameState, ship: Ship): void {
  if (!ship.carryingFlag) return;
  const flag = state.flags.find((f) => f.carriedBy === ship.id);
  if (!flag) return;
  flag.x = ship.bow.x;
  flag.y = ship.bow.y;
}

function dropFlagIfCarried(state: GameState, ship: Ship, at: Coord): void {
  if (!ship.carryingFlag) return;
  const flag = state.flags.find((f) => f.carriedBy === ship.id);
  ship.carryingFlag = false;
  if (!flag) return;
  flag.carriedBy = null;
  flag.dropped = true;
  flag.x = at.x;
  flag.y = at.y;
  pushEvent(state, {
    kind: "flag-drop",
    actor: ship.owner,
    public: true,
    text: `${flag.owner === 0 ? "Azure" : "Crimson"} flag dropped at ${formatGridLabel(flag)}.`,
  });
}

function returnFlag(state: GameState, flag: Flag, actor: PlayerId): void {
  flag.x = flag.home.x;
  flag.y = flag.home.y;
  flag.carriedBy = null;
  flag.dropped = false;
  pushEvent(state, {
    kind: "flag-return",
    actor,
    public: true,
    text: `${flag.owner === 0 ? "Azure" : "Crimson"} flag returned to base.`,
  });
}

function pickupFlag(state: GameState, ship: Ship, flag: Flag): void {
  flag.carriedBy = ship.id;
  flag.dropped = false;
  flag.x = ship.bow.x;
  flag.y = ship.bow.y;
  ship.carryingFlag = true;
  pushEvent(state, {
    kind: "flag-pickup",
    actor: ship.owner,
    public: true,
    text: `${ship.owner === 0 ? "Azure" : "Crimson"} ${ship.name} seized the ${
      flag.owner === 0 ? "Azure" : "Crimson"
    } flag.`,
  });
}

function resolveFlagsAt(state: GameState, ship: Ship): void {
  const cells = getShipCells(ship);

  for (const flag of state.flags) {
    if (flag.carriedBy) continue;
    if (!cells.some((cell) => cell.x === flag.x && cell.y === flag.y)) continue;

    if (flag.owner === ship.owner) {
      if (flag.dropped || flag.x !== flag.home.x || flag.y !== flag.home.y) {
        returnFlag(state, flag, ship.owner);
      }
      continue;
    }

    if (!ship.carryingFlag) {
      pickupFlag(state, ship, flag);
    }
  }

  if (ship.carryingFlag) {
    const home = state.bases[ship.owner];
    if (cells.some((cell) => sameCoord(cell, home))) {
      state.winner = ship.owner;
      state.winReason = "flag";
      pushEvent(state, {
        kind: "win",
        actor: ship.owner,
        public: true,
        text: `${ship.owner === 0 ? "Azure" : "Crimson"} captured the enemy flag.`,
      });
    }
  }
}

function checkElimination(state: GameState): void {
  if (state.winner !== null) return;
  for (const player of [0, 1] as PlayerId[]) {
    if (livingShips(state, player).length === 0) {
      const winner = otherPlayer(player);
      state.winner = winner;
      state.winReason = "elimination";
      pushEvent(state, {
        kind: "win",
        actor: winner,
        public: true,
        text: `${winner === 0 ? "Azure" : "Crimson"} eliminated the enemy fleet.`,
      });
      return;
    }
  }
}

function requireActiveShip(state: GameState, shipIdValue: string): Ship | string {
  if (state.winner !== null) return "The battle is already over.";
  const ship = getShip(state, shipIdValue);
  if (!ship || ship.sunk) return "That ship is not available.";
  if (ship.owner !== state.activePlayer) return "That ship belongs to the other fleet.";
  return ship;
}

export function moveShip(state: GameState, shipIdValue: string, to: Coord): ActionResult {
  const shipOrError = requireActiveShip(state, shipIdValue);
  if (typeof shipOrError === "string") return { ok: false, error: shipOrError };
  if (state.actionsUsed.moved) return { ok: false, error: "A ship has already moved this turn." };
  if (!inBounds(to)) return { ok: false, error: "That tile is off the chart." };

  const reachable = getReachableMoves(state, shipIdValue);
  if (!reachable.some((c) => sameCoord(c, to))) {
    return { ok: false, error: "That tile is out of range or blocked." };
  }

  const next = cloneState(state);
  const ship = getShip(next, shipIdValue);
  if (!ship) return { ok: false, error: "That ship is not available." };

  if (ship.length === 1) {
    const path = scoutPath(next, ship, to);
    if (!path) return { ok: false, error: "That tile is out of range or blocked." };
    ship.heading = path.heading;
    ship.bow = cloneCoord(to);
  } else {
    const plan = planSail(ship, to, ship.move);
    if (!plan) return { ok: false, error: "That tile is out of range or blocked." };
    ship.bow = cloneCoord(plan.bow);
  }
  next.actionsUsed.moved = true;
  syncCarriedFlag(next, ship);
  pushEvent(next, {
    kind: "move",
    actor: ship.owner,
    public: false,
    text: `${ship.owner === 0 ? "Azure" : "Crimson"} ${ship.name} sailed to ${formatGridLabel(to)}.`,
  });
  resolveFlagsAt(next, ship);
  rememberUndo(state, next);
  return { ok: true, state: next };
}

export function rotateShip(
  state: GameState,
  shipIdValue: string,
  direction: TurnDirection,
  pivotIndexChoice?: number,
): ActionResult {
  const shipOrError = requireActiveShip(state, shipIdValue);
  if (typeof shipOrError === "string") return { ok: false, error: shipOrError };
  if (state.actionsUsed.moved) return { ok: false, error: "A ship has already moved this turn." };
  if (shipOrError.length === 1) {
    return { ok: false, error: "Scouts change heading by sailing." };
  }
  if (pivotIndexChoice !== undefined && !isValidPivotIndex(shipOrError.length, pivotIndexChoice)) {
    return { ok: false, error: "That pivot is not on this hull." };
  }
  if (!canRotate(state, shipIdValue, direction, pivotIndexChoice)) {
    return { ok: false, error: "That turn is blocked." };
  }

  const next = cloneState(state);
  const ship = getShip(next, shipIdValue);
  if (!ship) return { ok: false, error: "That ship is not available." };
  const choice = chooseRotation(
    ship,
    direction,
    (pose) => hullFits(next, ship, pose.bow, pose.heading, ship.id),
    pivotIndexChoice,
  );
  if (!choice) return { ok: false, error: "That turn is blocked." };
  ship.bow = cloneCoord(choice.pose.bow);
  ship.heading = choice.pose.heading;
  next.actionsUsed.moved = true;
  syncCarriedFlag(next, ship);
  pushEvent(next, {
    kind: "rotate",
    actor: ship.owner,
    public: false,
    text: `${ship.owner === 0 ? "Azure" : "Crimson"} ${ship.name} turned ${
      direction === "left" ? "left" : "right"
    } to face ${ship.heading}.`,
  });
  resolveFlagsAt(next, ship);
  rememberUndo(state, next);
  return { ok: true, state: next };
}

export function fireShot(state: GameState, shipIdValue: string, target: Coord): ActionResult {
  const shipOrError = requireActiveShip(state, shipIdValue);
  if (typeof shipOrError === "string") return { ok: false, error: shipOrError };
  if (!canFireThisTurn(state)) {
    if (!state.firstTurnFireAllowed && state.turn === 1) {
      return { ok: false, error: "Opening turn is maneuver only — guns stay cold." };
    }
    return { ok: false, error: "A shot has already been fired this turn." };
  }
  if (!inBounds(target)) return { ok: false, error: "That tile is off the chart." };

  const ship = shipOrError;
  if (hullDistance(ship, target) > ship.fireRange) {
    return { ok: false, error: "Target is outside fire range." };
  }
  if (shipOccupies(ship, target)) {
    return { ok: false, error: "A ship cannot fire on its own hull." };
  }
  const occupant = shipAt(state, target.x, target.y);
  if (occupant && occupant.owner === ship.owner) {
    return { ok: false, error: "Cannot fire on a friendly ship." };
  }

  const next = cloneState(state);
  const shooter = getShip(next, shipIdValue);
  if (!shooter) return { ok: false, error: "That ship is not available." };

  const from = closestHullTile(shooter, target);
  const path = linePath(from, target);
  next.smokeTrails.push({
    id: `smoke-${next.turn}-${shooter.id}-${target.x}-${target.y}`,
    shooter: shooter.owner,
    from: cloneCoord(from),
    to: cloneCoord(target),
    path,
    createdOnTurn: next.turn,
  });

  const victim = shipAt(next, target.x, target.y);
  let record: ShotRecord;
  if (victim && victim.owner !== shooter.owner) {
    victim.hp -= shooter.damage;
    if (victim.hp <= 0) {
      victim.hp = 0;
      victim.sunk = true;
      dropFlagIfCarried(next, victim, target);
      record = {
        shooter: shooter.owner,
        shipId: shooter.id,
        from: cloneCoord(from),
        to: cloneCoord(target),
        result: "sink",
        damage: shooter.damage,
        sunkClass: victim.class,
        sunkShip: {
          id: victim.id,
          name: victim.name,
          class: victim.class,
          slot: victim.slot,
          owner: victim.owner,
          bow: cloneCoord(victim.bow),
          heading: victim.heading,
          length: victim.length,
          hull: getShipCells(victim).map((cell) => cloneCoord(cell)),
        },
        turn: next.turn,
      };
      pushEvent(next, {
        kind: "sink",
        actor: shooter.owner,
        public: true,
        text: `HIT — ${victim.owner === 0 ? "Azure" : "Crimson"} ${victim.name} sunk at ${formatGridLabel(target)}.`,
      });
    } else {
      record = {
        shooter: shooter.owner,
        shipId: shooter.id,
        from: cloneCoord(from),
        to: cloneCoord(target),
        result: "hit",
        damage: shooter.damage,
        sunkClass: null,
        sunkShip: null,
        turn: next.turn,
      };
      pushEvent(next, {
        kind: "hit",
        actor: shooter.owner,
        public: true,
        text: `HIT at ${formatGridLabel(target)}.`,
      });
    }
  } else {
    record = {
      shooter: shooter.owner,
      shipId: shooter.id,
      from: cloneCoord(from),
      to: cloneCoord(target),
      result: "miss",
      damage: 0,
      sunkClass: null,
      sunkShip: null,
      turn: next.turn,
    };
    pushEvent(next, {
      kind: "miss",
      actor: shooter.owner,
      public: true,
      text: `SPLASH at ${formatGridLabel(target)}.`,
    });
  }

  next.lastShots = [record];
  next.actionsUsed.fired = true;
  next.undoSnapshot = null;
  checkElimination(next);
  return { ok: true, state: next };
}

/** Fire, then pass the turn in the same action unless the shot ends the battle. */
export function commitFire(state: GameState, shipIdValue: string, target: Coord): ActionResult {
  const shot = fireShot(state, shipIdValue, target);
  if (!shot.ok) return shot;
  if (shot.state.winner !== null) return shot;
  return endTurn(shot.state);
}

function rememberUndo(previous: GameState, next: GameState): void {
  const snapshot = cloneState(previous);
  snapshot.undoSnapshot = null;
  next.undoSnapshot = snapshot;
}

export function undoTurn(state: GameState): ActionResult {
  if (state.winner !== null) return { ok: false, error: "The battle is already over." };
  if (state.actionsUsed.fired) return { ok: false, error: "Shots are final once fired." };
  if (!state.undoSnapshot || !state.actionsUsed.moved) {
    return { ok: false, error: "There is no move or turn to undo." };
  }
  const restored = cloneState(state.undoSnapshot);
  restored.undoSnapshot = null;
  return { ok: true, state: restored };
}

export function endTurn(state: GameState): ActionResult {
  if (state.winner !== null) return { ok: false, error: "The battle is already over." };
  const next = cloneState(state);
  next.smokeTrails = next.smokeTrails.filter((trail) => trail.createdOnTurn === next.turn);
  next.lastShots = next.lastShots.filter((shot) => shot.turn === next.turn);
  next.turn += 1;
  next.activePlayer = otherPlayer(next.activePlayer);
  next.actionsUsed = { moved: false, fired: false };
  next.undoSnapshot = null;
  return { ok: true, state: next };
}

export function applyAction(state: GameState, action: import("./types").GameAction): ActionResult {
  if (action.type === "move") return moveShip(state, action.shipId, action.to);
  if (action.type === "rotate") return rotateShip(state, action.shipId, action.direction, action.pivotIndex);
  if (action.type === "fire") return commitFire(state, action.shipId, action.target);
  if (action.type === "undo") return undoTurn(state);
  return endTurn(state);
}

export function visibleTiles(state: GameState, player: PlayerId): boolean[][] {
  const size = state.grid.length;
  const visible = Array.from({ length: size }, () => Array<boolean>(size).fill(false));
  for (const ship of livingShips(state, player)) {
    for (const origin of getShipCells(ship)) {
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          if (chebyshev(origin, { x, y }) <= ship.vision) {
            visible[y][x] = true;
          }
        }
      }
    }
  }
  return visible;
}

export function shipVisibleTo(ship: Ship, visible: boolean[][]): boolean {
  return getShipCells(ship).some((cell) => visible[cell.y]?.[cell.x] === true);
}

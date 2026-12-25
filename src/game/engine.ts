import {
  HOME_BASES,
  SHIP_CLASSES,
  SHIP_STATS,
  STARTING_POSITIONS,
  otherPlayer,
  shipId,
} from "./constants";
import {
  chebyshev,
  cloneCoord,
  formatGridLabel,
  inBounds,
  linePath,
  neighbors8,
  sameCoord,
  shipDisplayName,
} from "./geometry";
import { buildGrid, isIsland } from "./map";
import type {
  ActionResult,
  Coord,
  Flag,
  GameEvent,
  GameState,
  PlayerId,
  Ship,
  ShotRecord,
} from "./types";

export interface CreateGameOptions {
  firstTurnFireAllowed?: boolean;
}

export function cloneState(state: GameState): GameState {
  return structuredClone(state);
}

export function createGame(options: CreateGameOptions = {}): GameState {
  const ships: Ship[] = [];
  for (const owner of [0, 1] as PlayerId[]) {
    for (const shipClass of SHIP_CLASSES) {
      const stats = SHIP_STATS[shipClass];
      const pos = STARTING_POSITIONS[owner][shipClass];
      ships.push({
        id: shipId(owner, shipClass),
        owner,
        class: shipClass,
        hp: stats.hp,
        maxHp: stats.hp,
        x: pos.x,
        y: pos.y,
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
      x: HOME_BASES[0].x,
      y: HOME_BASES[0].y,
      home: cloneCoord(HOME_BASES[0]),
      carriedBy: null,
      dropped: false,
    },
    {
      owner: 1,
      x: HOME_BASES[1].x,
      y: HOME_BASES[1].y,
      home: cloneCoord(HOME_BASES[1]),
      carriedBy: null,
      dropped: false,
    },
  ];

  return {
    grid: buildGrid(),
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
    firstTurnFireAllowed: options.firstTurnFireAllowed ?? true,
  };
}

export function livingShips(state: GameState, owner?: PlayerId): Ship[] {
  return state.ships.filter((s) => !s.sunk && (owner === undefined || s.owner === owner));
}

export function shipAt(state: GameState, x: number, y: number): Ship | undefined {
  return livingShips(state).find((s) => s.x === x && s.y === y);
}

export function getShip(state: GameState, id: string): Ship | undefined {
  return state.ships.find((s) => s.id === id);
}

function pushEvent(state: GameState, event: Omit<GameEvent, "turn">): void {
  state.events.push({ ...event, turn: state.turn });
}

function occupied(state: GameState, x: number, y: number, ignoreId?: string): boolean {
  return livingShips(state).some((s) => s.id !== ignoreId && s.x === x && s.y === y);
}

export function canFireThisTurn(state: GameState): boolean {
  if (state.actionsUsed.fired) return false;
  if (!state.firstTurnFireAllowed && state.turn === 1) return false;
  return true;
}

export function getReachableMoves(state: GameState, shipIdValue: string): Coord[] {
  const ship = getShip(state, shipIdValue);
  if (!ship || ship.sunk) return [];

  const start = { x: ship.x, y: ship.y };
  const visited = new Map<string, number>();
  const queue: Array<{ c: Coord; dist: number }> = [{ c: start, dist: 0 }];
  visited.set(`${start.x},${start.y}`, 0);
  const reachable: Coord[] = [];

  while (queue.length > 0) {
    const current = queue.shift();
    if (!current) break;
    if (current.dist >= ship.move) continue;
    for (const next of neighbors8(current.c)) {
      const key = `${next.x},${next.y}`;
      if (visited.has(key)) continue;
      if (isIsland(state.grid, next.x, next.y)) continue;
      if (occupied(state, next.x, next.y, ship.id)) continue;
      const dist = current.dist + 1;
      visited.set(key, dist);
      reachable.push(next);
      queue.push({ c: next, dist });
    }
  }
  return reachable;
}

export function getFireableTiles(state: GameState, shipIdValue: string): Coord[] {
  const ship = getShip(state, shipIdValue);
  if (!ship || ship.sunk) return [];
  const tiles: Coord[] = [];
  for (let y = 0; y < state.grid.length; y++) {
    for (let x = 0; x < state.grid[y].length; x++) {
      if (x === ship.x && y === ship.y) continue;
      if (chebyshev(ship, { x, y }) > ship.fireRange) continue;
      const occupant = shipAt(state, x, y);
      if (occupant && occupant.owner === ship.owner) continue;
      tiles.push({ x, y });
    }
  }
  return tiles;
}

function syncCarriedFlag(state: GameState, ship: Ship): void {
  if (!ship.carryingFlag) return;
  const flag = state.flags.find((f) => f.carriedBy === ship.id);
  if (!flag) return;
  flag.x = ship.x;
  flag.y = ship.y;
}

function dropFlagIfCarried(state: GameState, ship: Ship): void {
  if (!ship.carryingFlag) return;
  const flag = state.flags.find((f) => f.carriedBy === ship.id);
  ship.carryingFlag = false;
  if (!flag) return;
  flag.carriedBy = null;
  flag.dropped = true;
  flag.x = ship.x;
  flag.y = ship.y;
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
  flag.x = ship.x;
  flag.y = ship.y;
  ship.carryingFlag = true;
  pushEvent(state, {
    kind: "flag-pickup",
    actor: ship.owner,
    public: true,
    text: `${ship.owner === 0 ? "Azure" : "Crimson"} ${shipDisplayName(ship.class)} seized the ${
      flag.owner === 0 ? "Azure" : "Crimson"
    } flag.`,
  });
}

function resolveFlagsAt(state: GameState, ship: Ship): void {
  const here = { x: ship.x, y: ship.y };

  for (const flag of state.flags) {
    if (flag.carriedBy) continue;
    if (flag.x !== here.x || flag.y !== here.y) continue;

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
    const home = HOME_BASES[ship.owner];
    if (sameCoord(ship, home)) {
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

  ship.x = to.x;
  ship.y = to.y;
  next.actionsUsed.moved = true;
  syncCarriedFlag(next, ship);
  pushEvent(next, {
    kind: "move",
    actor: ship.owner,
    public: false,
    text: `${ship.owner === 0 ? "Azure" : "Crimson"} ${shipDisplayName(ship.class)} moved to ${formatGridLabel(to)}.`,
  });
  resolveFlagsAt(next, ship);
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
  if (chebyshev(ship, target) > ship.fireRange) {
    return { ok: false, error: "Target is outside fire range." };
  }
  if (ship.x === target.x && ship.y === target.y) {
    return { ok: false, error: "A ship cannot fire on its own tile." };
  }
  const occupant = shipAt(state, target.x, target.y);
  if (occupant && occupant.owner === ship.owner) {
    return { ok: false, error: "Cannot fire on a friendly ship." };
  }

  const next = cloneState(state);
  const shooter = getShip(next, shipIdValue);
  if (!shooter) return { ok: false, error: "That ship is not available." };

  const from = { x: shooter.x, y: shooter.y };
  const path = linePath(from, target);
  next.smokeTrails.push({
    id: `smoke-${next.turn}-${shooter.id}-${target.x}-${target.y}`,
    shooter: shooter.owner,
    from,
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
      dropFlagIfCarried(next, victim);
      record = {
        shooter: shooter.owner,
        shipId: shooter.id,
        from,
        to: cloneCoord(target),
        result: "sink",
        damage: shooter.damage,
        sunkClass: victim.class,
        turn: next.turn,
      };
      pushEvent(next, {
        kind: "sink",
        actor: shooter.owner,
        public: true,
        text: `HIT — ${victim.owner === 0 ? "Azure" : "Crimson"} ${shipDisplayName(victim.class)} sunk at ${formatGridLabel(target)}.`,
      });
    } else {
      record = {
        shooter: shooter.owner,
        shipId: shooter.id,
        from,
        to: cloneCoord(target),
        result: "hit",
        damage: shooter.damage,
        sunkClass: null,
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
      from,
      to: cloneCoord(target),
      result: "miss",
      damage: 0,
      sunkClass: null,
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
  checkElimination(next);
  return { ok: true, state: next };
}

export function endTurn(state: GameState): ActionResult {
  if (state.winner !== null) return { ok: false, error: "The battle is already over." };
  const next = cloneState(state);
  next.smokeTrails = next.smokeTrails.filter((trail) => trail.createdOnTurn === next.turn);
  next.lastShots = next.lastShots.filter((shot) => shot.turn === next.turn);
  next.turn += 1;
  next.activePlayer = otherPlayer(next.activePlayer);
  next.actionsUsed = { moved: false, fired: false };
  return { ok: true, state: next };
}

export function applyAction(
  state: GameState,
  action: { type: "move"; shipId: string; to: Coord } | { type: "fire"; shipId: string; target: Coord } | { type: "endTurn" },
): ActionResult {
  if (action.type === "move") return moveShip(state, action.shipId, action.to);
  if (action.type === "fire") return fireShot(state, action.shipId, action.target);
  return endTurn(state);
}

export function visibleTiles(state: GameState, player: PlayerId): boolean[][] {
  const size = state.grid.length;
  const visible = Array.from({ length: size }, () => Array<boolean>(size).fill(false));
  for (const ship of livingShips(state, player)) {
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        if (chebyshev(ship, { x, y }) <= ship.vision) visible[y][x] = true;
      }
    }
  }
  return visible;
}

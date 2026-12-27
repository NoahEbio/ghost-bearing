export type PlayerId = 0 | 1;
export type ShipClass = "scout" | "cruiser" | "battleship";
export type ShipSlot = "scout1" | "scout2" | "cruiser" | "battleship";
export type Heading = "N" | "E" | "S" | "W";
export type ShipLength = 1 | 2 | 3;
export type Cell = "sea" | "island";
export type WinReason = "flag" | "elimination";
export type ShotResult = "hit" | "miss" | "sink";
export type FlagStatus = "base" | "carried" | "dropped" | "unknown";
export type TurnDirection = "left" | "right";

export interface Coord {
  x: number;
  y: number;
}

export interface ShipStats {
  hp: number;
  move: number;
  vision: number;
  fireRange: number;
  damage: number;
}

export interface Ship {
  id: string;
  owner: PlayerId;
  slot: ShipSlot;
  name: string;
  class: ShipClass;
  hp: number;
  maxHp: number;
  bow: Coord;
  heading: Heading;
  length: ShipLength;
  move: number;
  vision: number;
  fireRange: number;
  damage: number;
  carryingFlag: boolean;
  sunk: boolean;
}

export interface Flag {
  owner: PlayerId;
  x: number;
  y: number;
  home: Coord;
  carriedBy: string | null;
  dropped: boolean;
}

export interface SmokeTrail {
  id: string;
  shooter: PlayerId;
  from: Coord;
  to: Coord;
  path: Coord[];
  createdOnTurn: number;
}

export interface SunkShipInfo {
  id: string;
  name: string;
  class: ShipClass;
  slot: ShipSlot;
  owner: PlayerId;
  bow: Coord;
  heading: Heading;
  length: ShipLength;
  hull: Coord[];
}

export interface ShotRecord {
  shooter: PlayerId;
  shipId: string;
  from: Coord;
  to: Coord;
  result: ShotResult;
  damage: number;
  sunkClass: ShipClass | null;
  sunkShip: SunkShipInfo | null;
  turn: number;
}

export interface GameEvent {
  turn: number;
  kind:
    | "move"
    | "rotate"
    | "fire"
    | "hit"
    | "miss"
    | "sink"
    | "flag-pickup"
    | "flag-drop"
    | "flag-return"
    | "win";
  actor: PlayerId;
  text: string;
  public: boolean;
}

export interface ActionsUsed {
  moved: boolean;
  fired: boolean;
}

export interface GameState {
  seed: number;
  chartName: string;
  bases: [Coord, Coord];
  grid: Cell[][];
  ships: Ship[];
  flags: Flag[];
  smokeTrails: SmokeTrail[];
  lastShots: ShotRecord[];
  events: GameEvent[];
  turn: number;
  activePlayer: PlayerId;
  actionsUsed: ActionsUsed;
  winner: PlayerId | null;
  winReason: WinReason | null;
  firstTurnFireAllowed: boolean;
  undoSnapshot: GameState | null;
}

export interface PublicShip {
  id: string;
  owner: PlayerId;
  slot: ShipSlot;
  name: string;
  class: ShipClass;
  hp: number;
  maxHp: number;
  bow: Coord;
  heading: Heading;
  length: ShipLength;
  move: number;
  vision: number;
  fireRange: number;
  damage: number;
  carryingFlag: boolean;
}

export interface PublicFlag {
  owner: PlayerId;
  status: FlagStatus;
  x: number | null;
  y: number | null;
  carriedBy: string | null;
  home: Coord;
}

export interface PlayerView {
  you: PlayerId;
  seed: number;
  chartName: string;
  grid: Cell[][];
  visible: boolean[][];
  ships: PublicShip[];
  flags: PublicFlag[];
  smokeTrails: SmokeTrail[];
  lastShots: ShotRecord[];
  events: GameEvent[];
  turn: number;
  activePlayer: PlayerId;
  actionsUsed: ActionsUsed;
  winner: PlayerId | null;
  winReason: WinReason | null;
  homeBases: [Coord, Coord];
  firstTurnFireAllowed: boolean;
  canUndo: boolean;
}

export type GameAction =
  | { type: "move"; shipId: string; to: Coord }
  | { type: "rotate"; shipId: string; direction: TurnDirection; pivotIndex?: number }
  | { type: "fire"; shipId: string; target: Coord }
  | { type: "endTurn" }
  | { type: "holdFire" }
  | { type: "undo" };

export interface ActionError {
  ok: false;
  error: string;
}

export interface ActionOk {
  ok: true;
  state: GameState;
}

export type ActionResult = ActionOk | ActionError;

import { PLAYER_NAMES } from "../game/constants";
import { formatGridLabel } from "../game/geometry";
import { pivotLabel } from "../game/hull";
import type { Coord, PlayerView, PublicShip, TurnDirection } from "../game/types";
import { ShipSprite } from "./ShipSprite";

interface HudProps {
  view: PlayerView;
  selected: PublicShip | null;
  mode: "move" | "fire" | "idle";
  status: string;
  aim: Coord | null;
  hasFireTarget: boolean;
  onSelect: (ship: PublicShip) => void;
  onMode: (mode: "move" | "fire") => void;
  onShoot: () => void;
  onHoldFire: () => void;
  onUndo: () => void;
  onTurn: (direction: TurnDirection) => void;
  canTurnLeft: boolean;
  canTurnRight: boolean;
  canAct: boolean;
  commitPending: boolean;
  pivotIndex: number;
  onPivot: (index: number) => void;
}

export function Hud({
  view,
  selected,
  mode,
  status,
  aim,
  hasFireTarget,
  onSelect,
  onMode,
  onShoot,
  onHoldFire,
  onUndo,
  onTurn,
  canTurnLeft,
  canTurnRight,
  canAct,
  commitPending,
  pivotIndex,
  onPivot,
}: HudProps) {
  const mine = view.ships.filter((s) => s.owner === view.you);
  const yourTurn = view.activePlayer === view.you && view.winner === null;
  const showTurns = Boolean(selected && selected.length > 1 && canAct && !view.actionsUsed.moved && mode === "move");
  const holdAsPrimary = yourTurn && !hasFireTarget;
  const shootLabel = commitPending
    ? "Firing…"
    : holdAsPrimary
      ? "Hold Fire"
      : aim
        ? `Shoot · ${formatGridLabel(aim)}`
        : "Shoot";

  return (
    <aside className="hud" data-testid="hud">
      <div className="hud-top">
        <div>
          <div className="eyebrow">Turn {view.turn}</div>
          <h2>{yourTurn ? "Your orders" : `${PLAYER_NAMES[view.activePlayer]} acting`}</h2>
        </div>
        <div className={`fleet-tag fleet-${view.you}`}>{PLAYER_NAMES[view.you]}</div>
      </div>

      <p className="status" data-testid="status-line">
        {status}
      </p>

      <div className="action-row">
        <button
          type="button"
          className={mode === "move" ? "active" : ""}
          disabled={!canAct || view.actionsUsed.moved}
          onClick={() => onMode("move")}
          data-testid="mode-move"
        >
          Move {view.actionsUsed.moved ? "✓" : ""}
        </button>
        <button
          type="button"
          className={mode === "fire" ? "active" : ""}
          disabled={!canAct || view.actionsUsed.fired || (!view.firstTurnFireAllowed && view.turn === 1)}
          onClick={() => onMode("fire")}
          data-testid="mode-fire"
        >
          Fire {view.actionsUsed.fired ? "✓" : ""}
        </button>
        <button
          type="button"
          className="undo"
          disabled={!canAct || !view.canUndo}
          onClick={onUndo}
          data-testid="undo-move"
        >
          Undo
        </button>
        <button
          type="button"
          className={holdAsPrimary ? "end hold" : "end shoot"}
          disabled={!yourTurn || commitPending || (!holdAsPrimary && !aim)}
          onClick={holdAsPrimary ? onHoldFire : onShoot}
          data-testid={holdAsPrimary ? "hold-fire" : "shoot"}
        >
          {shootLabel}
        </button>
      </div>

      {yourTurn && hasFireTarget && (
        <button
          type="button"
          className="hold-fire-link"
          disabled={commitPending}
          onClick={onHoldFire}
          data-testid="hold-fire"
        >
          Hold Fire
        </button>
      )}

      {showTurns && selected && (
        <div className="maneuver-panel">
          <div className="pivot-row" data-testid="pivot-selector">
            <span>Pivot:</span>
            {Array.from({ length: selected.length }, (_, index) => (
              <button
                key={index}
                type="button"
                className={pivotIndex === index ? "active" : ""}
                data-testid={`pivot-${pivotLabel(selected.length, index).toLowerCase()}`}
                onClick={() => onPivot(index)}
              >
                {pivotLabel(selected.length, index)}
              </button>
            ))}
          </div>
          <div className="turn-row">
            <button
              type="button"
              data-testid="turn-left"
              disabled={!canTurnLeft}
              onClick={() => onTurn("left")}
            >
              Turn Left ↺
            </button>
            <button
              type="button"
              data-testid="turn-right"
              disabled={!canTurnRight}
              onClick={() => onTurn("right")}
            >
              Turn Right ↻
            </button>
          </div>
        </div>
      )}

      <div className="ship-list">
        {mine.map((ship) => (
          <button
            key={ship.id}
            type="button"
            className={`ship-card${selected?.id === ship.id ? " selected" : ""}`}
            onClick={() => onSelect(ship)}
            data-testid={`ship-${ship.id}`}
          >
            <span className="ship-card-art">
              <ShipSprite ship={ship} heading="N" />
            </span>
            <span className="ship-card-copy">
              <strong>
                {ship.name} {ship.carryingFlag ? "⚑" : ""}
              </strong>
              <span>
                HP {ship.hp}/{ship.maxHp} · Move {ship.move} · Vis {ship.vision} · Fire {ship.fireRange} · Dmg {ship.damage}
              </span>
            </span>
          </button>
        ))}
      </div>

      <div className="legend">
        <span>Fog hides enemy hulls.</span>
        <span>Smoke marks the last enemy salvo for one turn.</span>
        <span>Each fleet: Scout 1, Scout 2, Cruiser, Battleship.</span>
        <span>Battleship shots deal 2 damage. Tap a hull tile or Pivot to choose the turn point. Sail by tapping where the bow or stern should land.</span>
      </div>

      <ol className="log" data-testid="event-log">
        {view.events
          .slice(-6)
          .reverse()
          .map((event, i) => (
            <li key={`${event.turn}-${i}`}>{event.text}</li>
          ))}
      </ol>
    </aside>
  );
}

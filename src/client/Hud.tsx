import { PLAYER_NAMES } from "../game/constants";
import { shipDisplayName } from "../game/geometry";
import type { PlayerView, PublicShip, TurnDirection } from "../game/types";
import { ShipSprite } from "./ShipSprite";

interface HudProps {
  view: PlayerView;
  selected: PublicShip | null;
  mode: "move" | "fire" | "idle";
  status: string;
  onSelect: (ship: PublicShip) => void;
  onMode: (mode: "move" | "fire") => void;
  onEndTurn: () => void;
  onTurn: (direction: TurnDirection) => void;
  canTurnLeft: boolean;
  canTurnRight: boolean;
  canAct: boolean;
}

export function Hud({
  view,
  selected,
  mode,
  status,
  onSelect,
  onMode,
  onEndTurn,
  onTurn,
  canTurnLeft,
  canTurnRight,
  canAct,
}: HudProps) {
  const mine = view.ships.filter((s) => s.owner === view.you);
  const yourTurn = view.activePlayer === view.you && view.winner === null;
  const showTurns = Boolean(selected && selected.length > 1 && canAct && !view.actionsUsed.moved && mode === "move");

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
          className="end"
          disabled={!yourTurn}
          onClick={onEndTurn}
          data-testid="end-turn"
        >
          End Turn
        </button>
      </div>

      {showTurns && (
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
                {shipDisplayName(ship.class)} {ship.carryingFlag ? "⚑" : ""}
              </strong>
              <span>
                HP {ship.hp}/{ship.maxHp} · {ship.length} tile{ship.length > 1 ? "s" : ""} · Move {ship.move} · Vis{" "}
                {ship.vision} · Fire {ship.fireRange} · Dmg {ship.damage}
              </span>
            </span>
          </button>
        ))}
      </div>

      <div className="legend">
        <span>Fog hides enemy hulls.</span>
        <span>Smoke marks the last enemy salvo for one turn.</span>
        <span>Cruisers and battleships sail on their heading or turn 90°.</span>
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

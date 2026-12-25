import { useMemo } from "react";
import type { Coord, PlayerView, PublicShip } from "../game/types";
import { ShipSprite } from "./ShipSprite";

interface BoardProps {
  view: PlayerView;
  selectedId: string | null;
  mode: "move" | "fire" | "idle";
  highlights: Coord[];
  onTile: (coord: Coord) => void;
  onShip: (ship: PublicShip) => void;
}

function hpPips(ship: PublicShip) {
  return Array.from({ length: ship.maxHp }, (_, i) => (
    <span key={i} className={i < ship.hp ? "pip on" : "pip"} />
  ));
}

function ShipGlyph({ ship }: { ship: PublicShip }) {
  return (
    <div className={`ship ship-${ship.owner} class-${ship.class}${ship.carryingFlag ? " carrier" : ""}`}>
      <ShipSprite ship={ship} />
      <div className="pips">{hpPips(ship)}</div>
      {ship.carryingFlag && (
        <span className="carry-flag" title="Carrying enemy flag">
          ⚑
        </span>
      )}
    </div>
  );
}

function HitMarker({ result }: { result: "hit" | "miss" | "sink" }) {
  if (result === "miss") {
    return (
      <span className="marker miss" data-testid="marker-miss" aria-label="Splash">
        <svg viewBox="0 0 32 32">
          <circle cx="16" cy="16" r="12" />
          <circle cx="16" cy="16" r="7.2" />
          <circle cx="16" cy="16" r="2.4" />
        </svg>
      </span>
    );
  }
  return (
    <span className={`marker ${result}`} data-testid={`marker-${result}`} aria-label={result === "sink" ? "Sunk" : "Hit"}>
      <svg viewBox="0 0 32 32">
        <circle className="burst" cx="16" cy="16" r="11" />
        <path d="M8 8 L24 24 M24 8 L8 24" />
      </svg>
    </span>
  );
}

export function Board({ view, selectedId, mode, highlights, onTile, onShip }: BoardProps) {
  const highlightSet = useMemo(
    () => new Set(highlights.map((c) => `${c.x},${c.y}`)),
    [highlights],
  );
  const smokeCells = useMemo(() => {
    const origin = new Set<string>();
    const path = new Set<string>();
    for (const trail of view.smokeTrails) {
      origin.add(`${trail.from.x},${trail.from.y}`);
      for (const p of trail.path) path.add(`${p.x},${p.y}`);
    }
    return { origin, path };
  }, [view.smokeTrails]);

  const size = view.grid.length;
  const columns = Array.from({ length: size }, (_, x) => String.fromCharCode(65 + x));
  const rows = Array.from({ length: size }, (_, y) => y + 1);

  return (
    <div className="board-frame" data-testid="board-frame">
      <div className="corner-label" />
      <div className="col-labels" data-testid="col-labels">
        {columns.map((label) => (
          <span key={label}>{label}</span>
        ))}
      </div>
      <div className="row-labels" data-testid="row-labels">
        {rows.map((label) => (
          <span key={label}>{label}</span>
        ))}
      </div>
      <div className="board-wrap">
        <div
          className="board"
          style={{ gridTemplateColumns: `repeat(${size}, 1fr)` }}
          data-testid="board"
        >
          {view.grid.map((row, y) =>
            row.map((cell, x) => {
              const visible = view.visible[y][x];
              const ship = view.ships.find((s) => s.x === x && s.y === y);
              const flag = view.flags.find((f) => f.x === x && f.y === y && f.status !== "unknown");
              const shot = view.lastShots.find((s) => s.to.x === x && s.to.y === y);
              const key = `${x},${y}`;
              const highlighted = highlightSet.has(key);
              const isHome = view.homeBases.some((h) => h.x === x && h.y === y);
              const smoked = smokeCells.path.has(key);
              const smokeOrigin = smokeCells.origin.has(key);
              return (
                <button
                  key={key}
                  type="button"
                  className={[
                    "tile",
                    cell === "island" ? "island" : "sea",
                    visible ? "visible" : "fog",
                    highlighted ? `hl-${mode}` : "",
                    smoked ? "smoked" : "",
                    smokeOrigin ? "smoke-origin-tile" : "",
                    isHome ? "home" : "",
                    selectedId && ship?.id === selectedId ? "selected" : "",
                  ]
                    .filter(Boolean)
                    .join(" ")}
                  data-testid={`tile-${x}-${y}`}
                  data-x={x}
                  data-y={y}
                  onClick={() => {
                    if (ship && ship.owner === view.you) onShip(ship);
                    else onTile({ x, y });
                  }}
                >
                  {cell === "island" && (
                    <>
                      <span className="island-foam" />
                      <span className="island-land" />
                      <span className="island-bush" />
                    </>
                  )}
                  {flag && flag.status !== "carried" && (
                    <span className={`flag flag-${flag.owner}${flag.status === "dropped" ? " dropped" : ""}`}>
                      ⚑
                    </span>
                  )}
                  {ship && (visible || ship.owner === view.you) && <ShipGlyph ship={ship} />}
                  {smoked && (
                    <span className="smoke-trail" data-testid="smoke-puff" aria-hidden="true">
                      <i />
                      <i />
                      <i />
                    </span>
                  )}
                  {smokeOrigin && <span className="smoke-origin-ring" data-testid="smoke-origin" />}
                  {shot && <HitMarker result={shot.result} />}
                </button>
              );
            }),
          )}
        </div>
      </div>
    </div>
  );
}

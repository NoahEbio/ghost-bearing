import { useMemo } from "react";
import type { Coord, PlayerView, PublicShip } from "../game/types";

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
      <svg viewBox="0 0 40 40" aria-hidden="true">
        {ship.class === "scout" && <path d="M20 4 L32 30 L20 25 L8 30 Z" />}
        {ship.class === "cruiser" && <path d="M20 5 L30 16 L28 32 L12 32 L10 16 Z" />}
        {ship.class === "battleship" && (
          <path d="M8 18 L14 10 L26 10 L32 18 L30 32 L10 32 Z M18 10 L18 6 L22 6 L22 10" />
        )}
      </svg>
      <div className="pips">{hpPips(ship)}</div>
      {ship.carryingFlag && <span className="carry-flag">⚑</span>}
    </div>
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

  return (
    <div className="board-wrap">
      <svg className="smoke-layer" viewBox={`0 0 ${size} ${size}`} preserveAspectRatio="none">
        {view.smokeTrails.map((trail) => {
          const d = trail.path
            .map((p, i) => `${i === 0 ? "M" : "L"} ${p.x + 0.5} ${p.y + 0.5}`)
            .join(" ");
          return (
            <g key={trail.id} className={`smoke-trail shooter-${trail.shooter}`}>
              <path d={d} />
              <circle className="smoke-origin" cx={trail.from.x + 0.5} cy={trail.from.y + 0.5} r="0.38" />
            </g>
          );
        })}
      </svg>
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
            return (
              <button
                key={key}
                type="button"
                className={[
                  "tile",
                  cell === "island" ? "island" : "sea",
                  visible ? "visible" : "fog",
                  highlighted ? `hl-${mode}` : "",
                  smokeCells.path.has(key) ? "smoked" : "",
                  smokeCells.origin.has(key) ? "smoke-origin-tile" : "",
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
                <span className="coord">
                  {String.fromCharCode(65 + x)}
                  {y + 1}
                </span>
                {cell === "island" && <span className="island-mark" />}
                {flag && flag.status !== "carried" && (
                  <span className={`flag flag-${flag.owner}${flag.status === "dropped" ? " dropped" : ""}`}>
                    ⚑
                  </span>
                )}
                {ship && (visible || ship.owner === view.you) && <ShipGlyph ship={ship} />}
                {shot && (
                  <span className={`marker ${shot.result}`} data-testid={`marker-${shot.result}`}>
                    {shot.result === "miss" ? "SPLASH" : shot.result === "sink" ? "SUNK" : "HIT"}
                  </span>
                )}
              </button>
            );
          }),
        )}
      </div>
    </div>
  );
}

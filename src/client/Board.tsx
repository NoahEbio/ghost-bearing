import { useMemo } from "react";
import { hullBounds, shipOccupies } from "../game/hull";
import type { Coord, PlayerView, PublicShip } from "../game/types";
import { flagSpriteSrc, islandSpriteSrc, ShipSprite } from "./ShipSprite";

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

function HullOverlay({
  ship,
  selected,
}: {
  ship: PublicShip;
  selected: boolean;
}) {
  const bounds = hullBounds(ship);
  const horizontal = ship.heading === "E" || ship.heading === "W";
  return (
    <div
      className={`hull hull-${ship.owner}${horizontal ? " ew" : " ns"}${selected ? " selected" : ""}${
        ship.carryingFlag ? " carrier" : ""
      }`}
      data-testid={`hull-${ship.id}`}
      data-heading={ship.heading}
      data-length={ship.length}
      style={{
        gridColumn: `${bounds.minX + 1} / ${bounds.maxX + 2}`,
        gridRow: `${bounds.minY + 1} / ${bounds.maxY + 2}`,
        ["--len" as string]: String(ship.length),
      }}
    >
      <ShipSprite ship={ship} />
      <div className="pips">{hpPips(ship)}</div>
      {ship.carryingFlag && (
        <img className="carry-flag" src={flagSpriteSrc(ship.owner === 0 ? 1 : 0)} alt="Carrying enemy flag" />
      )}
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
  const columns = Array.from({ length: size }, (_, x) => String.fromCharCode(65 + x));
  const rows = Array.from({ length: size }, (_, y) => y + 1);
  const selectedShip = view.ships.find((s) => s.id === selectedId) ?? null;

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
          style={{
            gridTemplateColumns: `repeat(${size}, minmax(0, 1fr))`,
            gridTemplateRows: `repeat(${size}, minmax(0, 1fr))`,
          }}
          data-testid="board"
        >
          {view.grid.map((row, y) =>
            row.map((cell, x) => {
              const visible = view.visible[y][x];
              const ship = view.ships.find((s) => shipOccupies(s, { x, y }));
              const key = `${x},${y}`;
              const highlighted = highlightSet.has(key);
              const isHome = view.homeBases.some((h) => h.x === x && h.y === y);
              const smoked = smokeCells.path.has(key);
              const smokeOrigin = smokeCells.origin.has(key);
              const selectedHull = Boolean(selectedShip && shipOccupies(selectedShip, { x, y }));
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
                    selectedHull ? "selected" : "",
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
                    <img
                      className="island-sprite"
                      src={islandSpriteSrc(x, y)}
                      alt=""
                      draggable={false}
                      data-testid={`island-${x}-${y}`}
                    />
                  )}
                </button>
              );
            }),
          )}
        </div>
        <div
          className="piece-layer"
          style={{
            gridTemplateColumns: `repeat(${size}, 1fr)`,
            gridTemplateRows: `repeat(${size}, 1fr)`,
          }}
        >
          {view.ships
            .filter((ship) => view.visible.some((row, y) => row.some((seen, x) => seen && shipOccupies(ship, { x, y }))) || ship.owner === view.you)
            .map((ship) => (
              <HullOverlay key={ship.id} ship={ship} selected={ship.id === selectedId} />
            ))}
          {view.flags
            .filter((flag) => flag.status !== "unknown" && flag.status !== "carried" && flag.x !== null && flag.y !== null)
            .map((flag) => (
              <img
                key={`flag-${flag.owner}`}
                className={`flag-sprite${flag.status === "dropped" ? " dropped" : ""}`}
                src={flagSpriteSrc(flag.owner)}
                alt=""
                draggable={false}
                data-testid={`flag-${flag.owner}`}
                style={{ gridColumn: (flag.x ?? 0) + 1, gridRow: (flag.y ?? 0) + 1 }}
              />
            ))}
          {view.grid.map((row, y) =>
            row.map((_, x) => {
              const key = `${x},${y}`;
              const shot = view.lastShots.find((s) => s.to.x === x && s.to.y === y);
              return (
                <div
                  key={`fx-${key}`}
                  className="fx-cell"
                  style={{ gridColumn: x + 1, gridRow: y + 1 }}
                >
                  {smokeCells.path.has(key) && (
                    <span className="smoke-trail" data-testid="smoke-puff" aria-hidden="true">
                      <i />
                      <i />
                      <i />
                    </span>
                  )}
                  {smokeCells.origin.has(key) && <span className="smoke-origin-ring" data-testid="smoke-origin" />}
                  {shot && (
                    <img
                      className={`marker ${shot.result}`}
                      data-testid={`marker-${shot.result}`}
                      src={shot.result === "miss" ? "/sprites/splash-ring.png" : "/sprites/hit-blast.png"}
                      alt={shot.result === "miss" ? "Splash" : shot.result === "sink" ? "Sunk" : "Hit"}
                      draggable={false}
                    />
                  )}
                </div>
              );
            }),
          )}
        </div>
      </div>
    </div>
  );
}

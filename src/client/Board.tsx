import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { getShipCells, HEADING_DELTA, hullBounds, pivotCell, shipOccupies, sternCell } from "../game/hull";
import type { RotationChoice } from "../game/hull";
import type { Coord, PlayerView, PublicShip, ShotRecord, SunkShipInfo } from "../game/types";
import { flagSpriteSrc, islandSpriteSrc, markerSpriteSrc, ShipSprite } from "./ShipSprite";

interface BoardProps {
  view: PlayerView;
  selectedId: string | null;
  aim: Coord | null;
  mode: "move" | "fire" | "idle";
  highlights: Coord[];
  turnPreviews: Array<RotationChoice & { direction: "left" | "right" }>;
  pivotIndex?: number;
  movePreview?: PublicShip | null;
  onTile: (coord: Coord) => void;
  onShip: (ship: PublicShip) => void;
  onHoverTile?: (coord: Coord | null) => void;
}

interface ShotFx {
  key: string;
  shot: ShotRecord;
  phase: "flight" | "impact" | "sink";
}

function publicShipFromSunk(info: SunkShipInfo): PublicShip {
  return {
    id: info.id,
    owner: info.owner,
    slot: info.slot,
    name: info.name,
    class: info.class,
    hp: 0,
    maxHp: 1,
    bow: info.bow,
    heading: info.heading,
    length: info.length,
    move: 0,
    vision: 0,
    fireRange: 0,
    damage: 0,
    carryingFlag: false,
  };
}

function hpPips(ship: PublicShip) {
  return Array.from({ length: ship.maxHp }, (_, i) => (
    <span key={i} className={i < ship.hp ? "pip on" : "pip"} />
  ));
}

function sailLanding(ship: PublicShip, x: number, y: number): "bow" | "stern" | "" {
  if (ship.length <= 1) return "bow";
  const delta = HEADING_DELTA[ship.heading];
  const ahead = (x - ship.bow.x) * delta.x + (y - ship.bow.y) * delta.y;
  if (ahead > 0 && (delta.x === 0 || y === ship.bow.y) && (delta.y === 0 || x === ship.bow.x)) return "bow";
  const stern = sternCell(ship);
  const behind = (x - stern.x) * delta.x + (y - stern.y) * delta.y;
  if (behind < 0 && (delta.x === 0 || y === stern.y) && (delta.y === 0 || x === stern.x)) return "stern";
  return "";
}

function shotKey(shot: ShotRecord): string {
  return `${shot.turn}:${shot.shipId}:${shot.from.x},${shot.from.y}:${shot.to.x},${shot.to.y}:${shot.result}`;
}

function HullOverlay({
  ship,
  selected,
  recoil,
  struck,
  sinking,
  blasting,
  flagPulse,
  pivot,
}: {
  ship: PublicShip;
  selected: boolean;
  recoil: boolean;
  struck: boolean;
  sinking: boolean;
  blasting?: boolean;
  flagPulse: boolean;
  pivot: Coord | null;
}) {
  const bounds = hullBounds(ship);
  const horizontal = ship.heading === "E" || ship.heading === "W";
  const pivotOrigin =
    ship.length >= 3 && pivot
      ? {
          x: ((pivot.x - bounds.minX + 0.5) / (bounds.maxX - bounds.minX + 1)) * 100,
          y: ((pivot.y - bounds.minY + 0.5) / (bounds.maxY - bounds.minY + 1)) * 100,
        }
      : { x: 50, y: 50 };
  return (
    <div
      className={`hull hull-${ship.owner}${horizontal ? " ew" : " ns"}${selected ? " selected" : ""}${
        ship.carryingFlag ? " carrier" : ""
      }${recoil ? " recoil" : ""}${struck ? " struck" : ""}${blasting ? " blasting" : ""}${
        sinking ? " sinking" : ""
      }${flagPulse ? " flag-pulse" : ""}`}
      data-testid={sinking ? `hull-sinking-${ship.id}` : `hull-${ship.id}`}
      data-sinking={sinking ? "true" : undefined}
      data-hull-id={ship.id}
      data-heading={ship.heading}
      data-length={ship.length}
      data-bow={`${ship.bow.x},${ship.bow.y}`}
      data-pivot={pivot ? `${pivot.x},${pivot.y}` : undefined}
      style={{
        gridColumn: `${bounds.minX + 1} / ${bounds.maxX + 2}`,
        gridRow: `${bounds.minY + 1} / ${bounds.maxY + 2}`,
        ["--len" as string]: String(ship.length),
        ["--rot" as string]: `${ship.heading === "E" ? 90 : ship.heading === "S" ? 180 : ship.heading === "W" ? 270 : 0}deg`,
        ["--pivot-x" as string]: `${pivotOrigin.x}%`,
        ["--pivot-y" as string]: `${pivotOrigin.y}%`,
      }}
    >
      <div className="hull-spin">
        <ShipSprite ship={ship} heading="N" />
      </div>
      {recoil && <span className={`muzzle muzzle-${ship.heading}`} data-testid="muzzle-flash" aria-hidden="true" />}
      <div className="pips">{hpPips(ship)}</div>
      {ship.carryingFlag && (
        <img className="carry-flag" src={flagSpriteSrc(ship.owner === 0 ? 1 : 0)} alt="Carrying enemy flag" />
      )}
    </div>
  );
}

export function Board({
  view,
  selectedId,
  aim,
  mode,
  highlights,
  turnPreviews,
  pivotIndex,
  movePreview,
  onTile,
  onShip,
  onHoverTile,
}: BoardProps) {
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
  const layerRef = useRef<HTMLDivElement | null>(null);
  const prevRects = useRef<Map<string, { left: number; top: number }>>(new Map());
  const prevShips = useRef<PublicShip[]>([]);
  const prevHeadings = useRef<Map<string, string>>(new Map());
  const prevFlags = useRef<Set<string>>(new Set());
  const seenShot = useRef<string | null>(null);
  const shotTimers = useRef<number[]>([]);
  const [shotFx, setShotFx] = useState<ShotFx | null>(null);
  const latestShotKey = view.lastShots[0] ? shotKey(view.lastShots[0]) : "";
  const [ghosts, setGhosts] = useState<PublicShip[]>([]);
  const [flagPulseIds, setFlagPulseIds] = useState<Set<string>>(new Set());

  const visibleShips = view.ships.filter(
    (ship) =>
      view.visible.some((row, y) => row.some((seen, x) => seen && shipOccupies(ship, { x, y }))) ||
      ship.owner === view.you,
  );

  useLayoutEffect(() => {
    const layer = layerRef.current;
    const wrap = layer?.closest(".board-wrap");
    if (layer && wrap) {
      const bounds = wrap.getBoundingClientRect();
      for (const label of layer.querySelectorAll<HTMLElement>(".turn-ghost-label")) {
        label.style.setProperty("--label-shift-x", "0px");
        label.style.setProperty("--label-shift-y", "0px");
        const box = label.getBoundingClientRect();
        let shiftX = 0;
        let shiftY = 0;
        if (box.left < bounds.left + 3) shiftX = bounds.left + 3 - box.left;
        if (box.right + shiftX > bounds.right - 3) shiftX += bounds.right - 3 - (box.right + shiftX);
        if (box.top < bounds.top + 3) shiftY = bounds.top + 3 - box.top;
        if (box.bottom + shiftY > bounds.bottom - 3) shiftY += bounds.bottom - 3 - (box.bottom + shiftY);
        label.style.setProperty("--label-shift-x", `${shiftX}px`);
        label.style.setProperty("--label-shift-y", `${shiftY}px`);
      }
    }
    if (!layer) return;
    const layerBox = layer.getBoundingClientRect();
    const nextRects = new Map<string, { left: number; top: number }>();
    for (const el of layer.querySelectorAll<HTMLElement>("[data-hull-id]")) {
      const id = el.dataset.hullId;
      if (!id || el.classList.contains("sinking")) continue;
      const previousTransform = el.style.transform;
      el.style.transition = "none";
      el.style.transform = "none";
      const raw = el.getBoundingClientRect();
      const next = { left: raw.left - layerBox.left, top: raw.top - layerBox.top };
      const prev = prevRects.current.get(id);
      const ship = view.ships.find((item) => item.id === id);
      const turned = Boolean(ship && prevHeadings.current.get(id) && prevHeadings.current.get(id) !== ship.heading);
      if (ship) prevHeadings.current.set(id, ship.heading);
      nextRects.set(id, next);
      if (prev && !turned) {
        const dx = prev.left - next.left;
        const dy = prev.top - next.top;
        if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) {
          el.style.transform = `translate(${dx}px, ${dy}px)`;
          requestAnimationFrame(() => {
            el.style.transition = "transform 320ms ease";
            el.style.transform = "none";
          });
        } else {
          el.style.transform = previousTransform === "none" ? "" : previousTransform;
          el.style.transition = "";
        }
      } else {
        el.style.transform = "";
        el.style.transition = "";
      }
    }
    prevRects.current = nextRects;
  }, [view.ships, view.turn, view.activePlayer, turnPreviews]);

  useEffect(() => {
    const currentIds = new Set(view.ships.map((ship) => ship.id));
    const sunkId = view.lastShots[0]?.result === "sink" ? view.lastShots[0].sunkShip?.id : null;
    const departed = prevShips.current.filter((ship) => !currentIds.has(ship.id) && ship.id !== sunkId);
    prevShips.current = view.ships;
    if (departed.length === 0) return;
    setGhosts(departed);
    const timer = window.setTimeout(() => setGhosts([]), 420);
    return () => window.clearTimeout(timer);
  }, [view.ships, view.lastShots]);

  useEffect(() => {
    const carrying = new Set(view.ships.filter((ship) => ship.carryingFlag).map((ship) => ship.id));
    const fresh = [...carrying].filter((id) => !prevFlags.current.has(id));
    prevFlags.current = carrying;
    if (fresh.length === 0) return;
    setFlagPulseIds(new Set(fresh));
    const timer = window.setTimeout(() => setFlagPulseIds(new Set()), 420);
    return () => window.clearTimeout(timer);
  }, [view.ships]);

  useEffect(() => {
    const shot = view.lastShots[0];
    if (!shot) {
      seenShot.current = null;
      setShotFx(null);
      for (const timer of shotTimers.current) window.clearTimeout(timer);
      shotTimers.current = [];
      return;
    }
    const key = shotKey(shot);
    if (seenShot.current === key && shotTimers.current.length > 0) return;
    seenShot.current = key;
    for (const timer of shotTimers.current) window.clearTimeout(timer);
    setShotFx({ key, shot, phase: "flight" });
    const sinkShot = shot.result === "sink" && shot.sunkShip;
    shotTimers.current = [
      window.setTimeout(() => {
        setShotFx((current) => (current?.key === key ? { ...current, phase: "impact" } : current));
      }, 380),
      ...(sinkShot
        ? [
            window.setTimeout(() => {
              setShotFx((current) => (current?.key === key ? { ...current, phase: "sink" } : current));
            }, 780),
            window.setTimeout(() => {
              setShotFx((current) => (current?.key === key ? null : current));
            }, 1200),
          ]
        : [
            window.setTimeout(() => {
              setShotFx((current) => (current?.key === key ? null : current));
            }, 820),
          ]),
    ];
    return () => {
      for (const timer of shotTimers.current) window.clearTimeout(timer);
      shotTimers.current = [];
    };
  }, [latestShotKey]);

  const latestShot = view.lastShots[0] ?? null;
  const firingId = shotFx?.shot.shipId ?? null;
  const sunkInfo =
    shotFx && shotFx.phase !== "flight" && shotFx.shot.result === "sink" ? shotFx.shot.sunkShip : null;
  const sunkHull = sunkInfo ? publicShipFromSunk(sunkInfo) : null;
  const sunkHullKeys = useMemo(
    () => new Set((sunkInfo?.hull ?? []).map((cell) => `${cell.x},${cell.y}`)),
    [sunkInfo],
  );
  const struckShip =
    shotFx && shotFx.phase !== "flight" && shotFx.shot.result !== "miss"
      ? visibleShips.find((ship) => shipOccupies(ship, shotFx.shot.to)) ??
        ghosts.find((ship) => shipOccupies(ship, shotFx.shot.to)) ??
        sunkHull
      : null;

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
              const visible = view.visible[y][x] || sunkHullKeys.has(`${x},${y}`);
              const ship = view.ships.find((s) => shipOccupies(s, { x, y }));
              const key = `${x},${y}`;
              const highlighted = highlightSet.has(key);
              const isHome = view.homeBases.some((h) => h.x === x && h.y === y);
              const smoked = smokeCells.path.has(key);
              const smokeOrigin = smokeCells.origin.has(key);
              const selectedHull = Boolean(selectedShip && shipOccupies(selectedShip, { x, y }));
              const aimed = Boolean(aim && aim.x === x && aim.y === y);
              const previewHull = Boolean(movePreview && shipOccupies(movePreview, { x, y }));
              const landing = highlighted && mode === "move" && selectedShip ? sailLanding(selectedShip, x, y) : "";
              return (
                <button
                  key={key}
                  type="button"
                  className={[
                    "tile",
                    cell === "island" ? "island" : "sea",
                    visible ? "visible" : "fog",
                    highlighted ? `hl-${mode}` : "",
                    landing ? `land-${landing}` : "",
                    previewHull ? "sail-preview" : "",
                    smoked ? "smoked" : "",
                    smokeOrigin ? "smoke-origin-tile" : "",
                    isHome ? "home" : "",
                    selectedHull ? "selected" : "",
                    aimed ? "aimed" : "",
                  ]
                    .filter(Boolean)
                    .join(" ")}
                  data-testid={`tile-${x}-${y}`}
                  data-x={x}
                  data-y={y}
                  data-land={landing || undefined}
                  onMouseEnter={() => onHoverTile?.({ x, y })}
                  onMouseLeave={() => onHoverTile?.(null)}
                  onClick={() => {
                    if (ship && ship.owner === view.you && !(ship.id === selectedId && ship.length > 1 && mode === "move")) {
                      onShip(ship);
                    } else onTile({ x, y });
                  }}
                >
                  {cell === "island" && (
                    <img
                      className="island-sprite"
                      src={islandSpriteSrc(x, y, view.seed)}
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
          ref={layerRef}
          className="piece-layer"
          style={{
            gridTemplateColumns: `repeat(${size}, 1fr)`,
            gridTemplateRows: `repeat(${size}, 1fr)`,
          }}
        >
          {movePreview && (
            <div
              className="sail-ghost"
              data-testid="sail-preview"
              style={{
                gridColumn: `${hullBounds(movePreview).minX + 1} / ${hullBounds(movePreview).maxX + 2}`,
                gridRow: `${hullBounds(movePreview).minY + 1} / ${hullBounds(movePreview).maxY + 2}`,
              }}
            />
          )}
          {visibleShips.map((ship) => (
            <HullOverlay
              key={ship.id}
              ship={ship}
              selected={ship.id === selectedId}
              recoil={Boolean(shotFx && firingId === ship.id)}
              struck={struckShip?.id === ship.id}
              sinking={false}
              blasting={false}
              flagPulse={flagPulseIds.has(ship.id)}
              pivot={ship.length > 1 ? pivotCell(ship, ship.id === selectedId ? pivotIndex : undefined) : null}
            />
          ))}
          {ghosts.map((ship) => (
            <HullOverlay
              key={`ghost-${ship.id}`}
              ship={ship}
              selected={false}
              recoil={false}
              struck={struckShip?.id === ship.id}
              sinking
              blasting={false}
              flagPulse={false}
              pivot={null}
            />
          ))}
          {sunkHull && (
            <HullOverlay
              ship={sunkHull}
              selected={false}
              recoil={false}
              struck={shotFx?.phase === "impact"}
              sinking={shotFx?.phase === "sink"}
              blasting={shotFx?.phase === "impact"}
              flagPulse={false}
              pivot={sunkHull.length > 1 ? pivotCell(sunkHull) : null}
            />
          )}
          {turnPreviews.map((preview) => {
            const cells = getShipCells(preview.pose);
            const bounds = hullBounds(preview.pose);
            return (
              <div
                key={`preview-${preview.direction}`}
                className={`turn-ghost turn-ghost-${preview.direction}`}
                data-testid={`turn-preview-${preview.direction}`}
                style={{
                  gridColumn: `${bounds.minX + 1} / ${bounds.maxX + 2}`,
                  gridRow: `${bounds.minY + 1} / ${bounds.maxY + 2}`,
                }}
              >
                <span
                  className={[
                    "turn-ghost-label",
                    bounds.maxX >= 9 ? "label-end" : bounds.minX <= 2 ? "label-start" : "",
                    (preview.direction === "left" && bounds.minY <= 0) ||
                    (preview.direction === "right" && bounds.maxY >= size - 1)
                      ? "label-inside"
                      : "",
                  ]
                    .filter(Boolean)
                    .join(" ")}
                >
                  {preview.direction === "left" ? "Turn Left" : "Turn Right"}
                </span>
                {cells.map((cell) => (
                  <span key={`${cell.x},${cell.y}`} />
                ))}
              </div>
            );
          })}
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
              const shot = latestShot && latestShot.to.x === x && latestShot.to.y === y ? latestShot : null;
              const showImpact = Boolean(
                shot && (!shotFx || shotFx.phase === "impact" || shotKey(shot) !== shotFx.key),
              );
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
                  {aim && aim.x === x && aim.y === y && (
                    <span className="aim-reticle" data-testid="aim-reticle" aria-hidden="true" />
                  )}
                  {(
                    (selectedShip &&
                      selectedShip.length > 1 &&
                      pivotCell(selectedShip, pivotIndex).x === x &&
                      pivotCell(selectedShip, pivotIndex).y === y) ||
                    turnPreviews.some((preview) => preview.pivot.x === x && preview.pivot.y === y)
                  ) && <span className="pivot-dot" data-testid="pivot-dot" aria-hidden="true" />}
                  {shot && showImpact && (
                    <img
                      className={`marker ${shot.result} impact`}
                      data-testid={`marker-${shot.result}`}
                      src={markerSpriteSrc(shot.result)}
                      alt={shot.result === "miss" ? "Splash" : shot.result === "sink" ? "Sunk" : "Hit"}
                      draggable={false}
                    />
                  )}
                  {sunkHullKeys.has(key) && shotFx && shotFx.phase !== "flight" && (
                    <span className={`sink-burst${shotFx.phase === "sink" ? " fading" : ""}`} data-testid="sink-explosion" aria-hidden="true">
                      <img className="sink-blast" src={markerSpriteSrc("sink")} alt="" draggable={false} />
                      <i className="sink-shockwave" />
                      <i className="sink-smoke" />
                      {shotFx.phase === "sink" && (
                        <img className="sink-ripple" src={markerSpriteSrc("miss")} alt="" draggable={false} />
                      )}
                    </span>
                  )}
                </div>
              );
            }),
          )}
          {shotFx?.phase === "flight" && (
            <span
              className="shot-tracer"
              data-testid="shot-tracer"
              style={{
                ["--from-x" as string]: String(shotFx.shot.from.x),
                ["--from-y" as string]: String(shotFx.shot.from.y),
                ["--to-x" as string]: String(shotFx.shot.to.x),
                ["--to-y" as string]: String(shotFx.shot.to.y),
                ["--grid" as string]: String(size),
              }}
            />
          )}
        </div>
      </div>
    </div>
  );
}

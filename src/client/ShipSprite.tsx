import { islandSpriteIndex } from "../game/chart";
import { HEADING_DEGREES } from "../game/hull";
import type { Heading, PlayerId, PublicShip, ShipClass } from "../game/types";

export function fleetName(owner: PlayerId): "azure" | "crimson" {
  return owner === 0 ? "azure" : "crimson";
}

/** Resolve a public asset against Vite's base so GitHub Pages subpaths keep working. */
export function assetUrl(path: string): string {
  const base = import.meta.env.BASE_URL || "./";
  return `${base}${path.replace(/^\//, "")}`;
}

export function shipSpriteSrc(shipClass: ShipClass, owner: PlayerId): string {
  return assetUrl(`sprites/${shipClass}-${fleetName(owner)}.png`);
}

export function flagSpriteSrc(owner: PlayerId): string {
  return assetUrl(`sprites/flag-${fleetName(owner)}.png`);
}

export function islandSpriteSrc(x: number, y: number, seed = 1): string {
  return assetUrl(islandSpriteIndex(seed, x, y) === 1 ? "sprites/island-1.png" : "sprites/island-2.png");
}

export function markerSpriteSrc(result: "miss" | "hit" | "sink"): string {
  return assetUrl(result === "miss" ? "sprites/splash-ring.png" : "sprites/hit-blast.png");
}

export function ShipSprite({
  ship,
  heading,
}: {
  ship: Pick<PublicShip, "class" | "owner" | "heading" | "length">;
  heading?: Heading;
}) {
  const face = heading ?? ship.heading;
  return (
    <img
      className="ship-sprite"
      src={shipSpriteSrc(ship.class, ship.owner)}
      alt=""
      draggable={false}
      data-heading={face}
      style={{
        ["--rot" as string]: `${HEADING_DEGREES[face]}deg`,
        ["--len" as string]: String(ship.length),
      }}
    />
  );
}

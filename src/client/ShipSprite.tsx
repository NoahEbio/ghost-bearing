import { HEADING_DEGREES } from "../game/hull";
import type { Heading, PlayerId, PublicShip, ShipClass } from "../game/types";

export function fleetName(owner: PlayerId): "azure" | "crimson" {
  return owner === 0 ? "azure" : "crimson";
}

export function shipSpriteSrc(shipClass: ShipClass, owner: PlayerId): string {
  return `/sprites/${shipClass}-${fleetName(owner)}.png`;
}

export function flagSpriteSrc(owner: PlayerId): string {
  return `/sprites/flag-${fleetName(owner)}.png`;
}

export function islandSpriteSrc(x: number, y: number): string {
  return (x + y) % 2 === 0 ? "/sprites/island-1.png" : "/sprites/island-2.png";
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
      style={{ ["--rot" as string]: `${HEADING_DEGREES[face]}deg`, ["--len" as string]: String(ship.length) }}
    />
  );
}

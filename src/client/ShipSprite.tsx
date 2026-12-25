import type { PublicShip } from "../game/types";

function hullColors(owner: PublicShip["owner"]) {
  return owner === 0
    ? { hull: "#1a66b5", deck: "#e8f5ff", trim: "#0b335c", turret: "#f7fbff", barrel: "#0d3d6e", mark: "#7ec8ff", cabin: "#c5e4fb" }
    : { hull: "#c43b32", deck: "#fff1ec", trim: "#6d1814", turret: "#fff8f6", barrel: "#7a1d18", mark: "#ff9a8c", cabin: "#ffd2c8" };
}

export function ShipSprite({ ship }: { ship: PublicShip }) {
  const c = hullColors(ship.owner);
  return (
    <svg viewBox="0 0 64 64" className="ship-svg" aria-hidden="true">
      {ship.class === "scout" && (
        <g>
          <ellipse cx="32" cy="54" rx="7" ry="3.2" fill="rgba(255,255,255,0.35)" />
          <path
            d="M32 5 C36 10 39 16 39.5 24 L40 48 C40 52 36.5 55 32 55 C27.5 55 24 52 24 48 L24.5 24 C25 16 28 10 32 5 Z"
            fill={c.hull}
            stroke={c.trim}
            strokeWidth="1.5"
          />
          <path d="M28 22 L36 22 L36.4 44 L27.6 44 Z" fill={c.deck} />
          <rect x="28.2" y="26" width="7.6" height="8" rx="1.4" fill={c.cabin} stroke={c.trim} strokeWidth="0.9" />
          <circle cx="32" cy="18.5" r="3.4" fill={c.turret} stroke={c.trim} strokeWidth="1" />
          <rect x="31.1" y="10" width="1.8" height="8" rx="0.6" fill={c.barrel} />
          <rect x="26.5" y="36.5" width="11" height="2" rx="0.6" fill={c.mark} />
        </g>
      )}
      {ship.class === "cruiser" && (
        <g>
          <ellipse cx="32" cy="55" rx="10" ry="3.4" fill="rgba(255,255,255,0.32)" />
          <path
            d="M32 4 C39 10 44 17 44.5 26 L45 49 C45 53.5 39.5 56.5 32 56.5 C24.5 56.5 19 53.5 19 49 L19.5 26 C20 17 25 10 32 4 Z"
            fill={c.hull}
            stroke={c.trim}
            strokeWidth="1.6"
          />
          <path d="M25 20 L39 20 L39.4 46 L24.6 46 Z" fill={c.deck} />
          <circle cx="32" cy="16.5" r="4.2" fill={c.turret} stroke={c.trim} strokeWidth="1.1" />
          <rect x="30.9" y="7.5" width="2.2" height="8.5" rx="0.7" fill={c.barrel} />
          <rect x="27.5" y="24" width="9" height="10" rx="1.6" fill={c.cabin} stroke={c.trim} strokeWidth="1" />
          <rect x="30.6" y="21.5" width="2.8" height="4" rx="0.6" fill={c.trim} />
          <circle cx="32" cy="42.5" r="3.8" fill={c.turret} stroke={c.trim} strokeWidth="1.1" />
          <rect x="31" y="45.5" width="2" height="7" rx="0.6" fill={c.barrel} />
          <rect x="23.5" y="34.5" width="17" height="2.2" rx="0.6" fill={c.mark} />
        </g>
      )}
      {ship.class === "battleship" && (
        <g>
          <ellipse cx="32" cy="55.5" rx="13" ry="3.6" fill="rgba(255,255,255,0.3)" />
          <path
            d="M32 3.5 C42 10 50 18 50.5 28 L51 49 C51 54 43 57.5 32 57.5 C21 57.5 13 54 13 49 L13.5 28 C14 18 22 10 32 3.5 Z"
            fill={c.hull}
            stroke={c.trim}
            strokeWidth="1.8"
          />
          <path d="M20 20 L44 20 L44.5 47 L19.5 47 Z" fill={c.deck} />
          <circle cx="24.5" cy="16.5" r="4.6" fill={c.turret} stroke={c.trim} strokeWidth="1.15" />
          <circle cx="39.5" cy="16.5" r="4.6" fill={c.turret} stroke={c.trim} strokeWidth="1.15" />
          <rect x="22.2" y="6.8" width="2.1" height="9" rx="0.6" fill={c.barrel} />
          <rect x="25.4" y="6.8" width="2.1" height="9" rx="0.6" fill={c.barrel} />
          <rect x="36.5" y="6.8" width="2.1" height="9" rx="0.6" fill={c.barrel} />
          <rect x="39.7" y="6.8" width="2.1" height="9" rx="0.6" fill={c.barrel} />
          <rect x="26.5" y="24.5" width="11" height="11" rx="1.8" fill={c.cabin} stroke={c.trim} strokeWidth="1.05" />
          <rect x="30.4" y="21.2" width="3.2" height="4.4" rx="0.6" fill={c.trim} />
          <circle cx="32" cy="43" r="4.2" fill={c.turret} stroke={c.trim} strokeWidth="1.1" />
          <rect x="30.9" y="46.4" width="2.2" height="7.2" rx="0.6" fill={c.barrel} />
          <rect x="19" y="35.5" width="26" height="2.4" rx="0.7" fill={c.mark} />
        </g>
      )}
    </svg>
  );
}

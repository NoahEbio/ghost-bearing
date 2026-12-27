import type { PlayerId, ShotRecord, WinReason } from "./types";

export function sinkBannerText(you: PlayerId, shot: ShotRecord | null | undefined): string | null {
  if (!shot || shot.result !== "sink" || !shot.sunkShip) return null;
  if (you === shot.shooter) return `You sunk my ${shot.sunkShip.name}!`;
  if (you === shot.sunkShip.owner) return `Your ${shot.sunkShip.name} was sunk!`;
  return null;
}

export function outcomeTitle(
  winner: PlayerId,
  you: PlayerId,
  mode: "hotseat" | "ai" | "online",
): { kind: "win" | "lose"; title: string } {
  if (mode === "hotseat") {
    return { kind: "win", title: winner === 0 ? "Azure Victory!" : "Crimson Victory!" };
  }
  if (winner === you) return { kind: "win", title: "VICTORY!" };
  return { kind: "lose", title: "DEFEAT" };
}

export function outcomeReason(
  winner: PlayerId,
  you: PlayerId,
  reason: WinReason | null,
  mode: "hotseat" | "ai" | "online",
): string {
  const won = mode === "hotseat" || winner === you;
  if (reason === "flag") return won ? "Flag Captured" : "Your Flag Was Captured";
  return won ? "Enemy Fleet Sunk" : "Your Fleet Was Sunk";
}

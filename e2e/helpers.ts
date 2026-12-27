import { expect, type Page } from "@playwright/test";

export interface HullInfo {
  bow: { x: number; y: number };
  heading: "N" | "E" | "S" | "W";
  length: number;
  tiles: string[];
}

const DELTA = {
  N: { x: 0, y: -1 },
  E: { x: 1, y: 0 },
  S: { x: 0, y: 1 },
  W: { x: -1, y: 0 },
} as const;

export async function hullInfo(page: Page, shipId: string): Promise<HullInfo> {
  const hull = page.getByTestId(`hull-${shipId}`);
  await expect(hull).toBeVisible();
  const bowRaw = (await hull.getAttribute("data-bow")) ?? "";
  const [x, y] = bowRaw.split(",").map(Number);
  const heading = ((await hull.getAttribute("data-heading")) ?? "N") as HullInfo["heading"];
  const length = Number(await hull.getAttribute("data-length"));
  const delta = DELTA[heading];
  const tiles = Array.from({ length }, (_, i) => `tile-${x - delta.x * i}-${y - delta.y * i}`);
  return { bow: { x, y }, heading, length, tiles };
}

export async function clickFirstHighlight(page: Page, kind: "move" | "fire"): Promise<string> {
  const tile = page.locator(`.tile.hl-${kind}`).first();
  await expect(tile).toBeVisible();
  const id = (await tile.getAttribute("data-testid")) ?? "";
  await tile.click();
  return id;
}

export async function islandSignature(page: Page): Promise<string> {
  return page.locator("img.island-sprite").evaluateAll((images) =>
    images
      .map((img) => img.closest("[data-testid]")?.getAttribute("data-testid") ?? "")
      .sort()
      .join("|"),
  );
}

export async function startLocalMatch(page: Page, mode: "hotseat" | "ai", seed?: number): Promise<void> {
  await page.goto(seed ? `/?seed=${seed}` : "/");
  await page.getByTestId(mode === "hotseat" ? "mode-hotseat" : "mode-ai").click();
  await expect(page.getByTestId("board")).toBeVisible();
  await expect(page.getByTestId("chart-tag")).toBeVisible();
}

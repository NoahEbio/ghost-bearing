import { expect, test } from "@playwright/test";
import path from "node:path";

const artifacts = "/cursor/stores/self/artifacts";

async function expectJoinControlsInsideCard(page: import("@playwright/test").Page) {
  const card = page.locator(".join-card");
  const input = page.getByTestId("join-code");
  const button = page.getByTestId("join-room");
  await expect(card).toBeVisible();
  const cardBox = await card.boundingBox();
  const inputBox = await input.boundingBox();
  const buttonBox = await button.boundingBox();
  expect(cardBox).toBeTruthy();
  expect(inputBox).toBeTruthy();
  expect(buttonBox).toBeTruthy();
  if (!cardBox || !inputBox || !buttonBox) return;
  const pad = 2;
  expect(inputBox.x).toBeGreaterThanOrEqual(cardBox.x + pad);
  expect(buttonBox.x).toBeGreaterThanOrEqual(cardBox.x + pad);
  expect(inputBox.x + inputBox.width).toBeLessThanOrEqual(cardBox.x + cardBox.width - pad);
  expect(buttonBox.x + buttonBox.width).toBeLessThanOrEqual(cardBox.x + cardBox.width - pad);
}

test("lobby sea battle view", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Ghost Bearing" })).toBeVisible();
  await expectJoinControlsInsideCard(page);
  await expect(page.getByTestId("rules-panel")).toContainText("Scout 1, Scout 2, Cruiser, Battleship");
  await expect(page.getByTestId("rules-panel")).toContainText("Battleship shots deal 2 damage");
  await page.screenshot({ path: path.join(artifacts, "lobby_sea_battle.png"), fullPage: true });

  await page.setViewportSize({ width: 390, height: 844 });
  await expectJoinControlsInsideCard(page);
  await expect(page.getByTestId("rules-panel")).toBeVisible();
  const lobbyOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  expect(lobbyOverflow).toBe(false);
  await page.screenshot({ path: path.join(artifacts, "lobby_sea_battle_mobile.png"), fullPage: true });
});

test("hot-seat privacy handoff and smoke trail on the opponent turn", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.goto("/");
  await page.getByTestId("mode-hotseat").click();
  await expect(page.getByTestId("board")).toBeVisible();
  await expect(page.getByTestId("col-labels")).toContainText("A");
  await expect(page.getByTestId("row-labels")).toContainText("12");

  await page.getByTestId("ship-p0-battleship").click();
  await expect(page.getByTestId("tile-10-7")).toHaveClass(/hl-move/);
  await expect(page.getByTestId("turn-left")).toBeVisible();
  await expect(page.getByTestId("turn-right")).toBeEnabled();
  await page.screenshot({ path: path.join(artifacts, "desktop_move_highlights_v2b.png"), fullPage: true });
  await page.getByTestId("mode-fire").click();
  await expect(page.getByTestId("tile-10-6")).toHaveClass(/hl-fire/);
  await page.screenshot({ path: path.join(artifacts, "desktop_fire_highlights_v2.png"), fullPage: true });
  await page.getByTestId("tile-10-6").click();
  await expect(page.getByTestId("marker-miss")).toBeVisible();
  await expect(page.getByTestId("event-log")).toContainText("SPLASH at K7");
  await page.getByTestId("end-turn").click();

  await expect(page.getByTestId("handoff")).toBeVisible();
  await expect(page.getByTestId("board")).toHaveCount(0);
  await page.screenshot({ path: path.join(artifacts, "hotseat_privacy_handoff_v2.png"), fullPage: true });

  await page.getByTestId("handoff-continue").click();
  await expect(page.getByTestId("board")).toBeVisible();
  await expect(page.locator(".smoke-trail")).toHaveCount(3);
  await expect(page.getByTestId("tile-10-8")).toHaveClass(/smoke-origin-tile/);
  await expect(page.getByTestId("tile-2-11")).toHaveClass(/fog/);
  await page.screenshot({
    path: path.join(artifacts, "desktop_smoke_trail_fog_v2b.png"),
    fullPage: true,
  });
});

test("online two-player sync and fog isolation", async ({ browser }) => {
  const host = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  const guest = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  const p1 = await host.newPage();
  const p2 = await guest.newPage();

  await p1.goto("/");
  await p1.getByTestId("mode-create").click();
  const code = (await p1.getByTestId("room-code").innerText()).trim();
  expect(code).toMatch(/^[A-Z0-9]{6}$/);
  await p1.screenshot({ path: path.join(artifacts, "online_waiting_room_v2.png"), fullPage: true });

  await expect(p1.getByTestId("invite-url")).toContainText(`?room=${code}`);
  await expect(p1.getByTestId("share-invite")).toBeVisible();
  await expect(p1.getByTestId("copy-link")).toHaveText("Copy Invite Link");

  await p2.goto(`/?room=${code}`);
  await expect(p1.getByTestId("board")).toBeVisible();
  await expect(p2.getByTestId("board")).toBeVisible();

  await expect(p2.getByTestId("ship-p0-scout1")).toHaveCount(0);
  await expect(p1.getByTestId("ship-p0-scout1")).toBeVisible();

  await p1.getByTestId("ship-p0-scout1").click();
  await p1.getByTestId("tile-2-9").click();
  await expect(p1.getByTestId("event-log")).toContainText("Scout 1 sailed to C10");
  await expect(p1.getByTestId("hull-p0-scout1")).toBeVisible();
  const scoutHull = await p1.getByTestId("hull-p0-scout1").boundingBox();
  const scoutTile = await p1.getByTestId("tile-2-9").boundingBox();
  expect(scoutHull && scoutTile).toBeTruthy();
  if (scoutHull && scoutTile) {
    expect(scoutHull.x).toBeGreaterThanOrEqual(scoutTile.x - 2);
    expect(scoutHull.y).toBeGreaterThanOrEqual(scoutTile.y - 2);
    expect(scoutHull.x + scoutHull.width).toBeLessThanOrEqual(scoutTile.x + scoutTile.width + 2);
    expect(scoutHull.y + scoutHull.height).toBeLessThanOrEqual(scoutTile.y + scoutTile.height + 2);
  }
  await expect(p2.getByTestId("ship-p0-scout1")).toHaveCount(0);
  await expect(p2.getByTestId("hull-p0-scout1")).toHaveCount(0);

  await p1.getByTestId("ship-p0-battleship").click();
  await p1.getByTestId("mode-fire").click();
  await p1.getByTestId("tile-10-6").click();
  await p1.getByTestId("end-turn").click();

  await expect(p2.locator(".smoke-trail")).toHaveCount(3);
  await expect(p2.getByTestId("event-log")).toContainText("SPLASH at K7");
  await expect(p2.getByTestId("ship-p0-battleship")).toHaveCount(0);
  await expect(p2.getByTestId("hull-p0-battleship")).toHaveCount(0);
  await p2.screenshot({
    path: path.join(artifacts, "online_p2_fog_and_smoke_v2.png"),
    fullPage: true,
  });

  await host.close();
  await guest.close();
});

test("mobile viewport layout with ship selected", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.getByTestId("mode-ai").click();
  await expect(page.getByTestId("board")).toBeVisible();
  await expect(page.getByTestId("hud")).toBeVisible();
  await page.getByTestId("ship-p0-scout1").click();
  await expect(page.getByTestId("ship-p0-scout1")).toHaveClass(/selected/);
  await expect(page.getByTestId("tile-2-9")).toHaveClass(/hl-move/);
  await expect(page.getByTestId("status-line")).toContainText("Scout 1 selected");
  const hudBox = await page.getByTestId("hud").boundingBox();
  const boardBox = await page.getByTestId("board-frame").boundingBox();
  expect(hudBox?.width ?? 0).toBeGreaterThan(350);
  expect(boardBox?.width ?? 0).toBeGreaterThan(350);
  expect(hudBox && boardBox).toBeTruthy();
  if (hudBox && boardBox) {
    const gap = hudBox.y - (boardBox.y + boardBox.height);
    expect(gap).toBeGreaterThanOrEqual(0);
    expect(gap).toBeLessThan(16);
  }
  await page.getByTestId("mode-fire").click();
  await expect(page.getByTestId("tile-2-9")).toHaveClass(/hl-fire/);
  await page.getByTestId("tile-2-9").click();
  await expect(page.getByTestId("event-log")).toContainText("SPLASH");
  const logBox = await page.getByTestId("event-log").boundingBox();
  expect(logBox?.height ?? 0).toBeGreaterThan(10);
  await page.screenshot({ path: path.join(artifacts, "mobile_solo_chart_v2e.png"), fullPage: false });
  await page.screenshot({ path: path.join(artifacts, "mobile_fire_highlights_v2e.png"), fullPage: false });
});

async function expectSpritesLoaded(page: import("@playwright/test").Page) {
  const images = page.locator("img.ship-sprite, img.island-sprite, img.flag-sprite");
  await expect(images.first()).toBeVisible();
  const count = await images.count();
  expect(count).toBeGreaterThan(6);
  for (let i = 0; i < count; i++) {
    const loaded = await images.nth(i).evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0);
    expect(loaded).toBe(true);
  }
}

async function expectSpriteCentered(
  page: import("@playwright/test").Page,
  shipId: string,
  tileIds: string[],
) {
  const hull = page.getByTestId(`hull-${shipId}`);
  const sprite = hull.locator("img.ship-sprite");
  const pips = hull.locator(".pips");
  await expect(hull).toBeVisible();
  const hullBox = await hull.boundingBox();
  const spriteBox = await sprite.boundingBox();
  const pipBox = await pips.boundingBox();
  const tiles = [];
  for (const id of tileIds) {
    const box = await page.getByTestId(id).boundingBox();
    expect(box).toBeTruthy();
    if (box) tiles.push(box);
  }
  expect(hullBox && spriteBox && pipBox && tiles.length === tileIds.length).toBeTruthy();
  if (!hullBox || !spriteBox || !pipBox || tiles.length !== tileIds.length) return;
  const minX = Math.min(...tiles.map((tile) => tile.x));
  const minY = Math.min(...tiles.map((tile) => tile.y));
  const maxX = Math.max(...tiles.map((tile) => tile.x + tile.width));
  const maxY = Math.max(...tiles.map((tile) => tile.y + tile.height));
  const cellCx = (minX + maxX) / 2;
  const cellCy = (minY + maxY) / 2;
  const spriteCx = spriteBox.x + spriteBox.width / 2;
  const spriteCy = spriteBox.y + spriteBox.height / 2;
  expect(Math.abs(spriteCx - cellCx)).toBeLessThan(1.5);
  expect(Math.abs(spriteCy - cellCy)).toBeLessThan(1.5);
  expect(Math.abs(hullBox.x - minX)).toBeLessThan(1.5);
  expect(Math.abs(hullBox.y - minY)).toBeLessThan(1.5);
  expect(pipBox.y).toBeGreaterThanOrEqual(minY - 0.5);
  expect(pipBox.y + pipBox.height).toBeLessThanOrEqual(maxY + 0.5);
}

async function expectHullSpan(page: import("@playwright/test").Page, shipId: string, tiles: number, axis: "x" | "y") {
  const hull = page.getByTestId(`hull-${shipId}`);
  const tile = page.getByTestId("tile-0-0");
  await expect(hull).toBeVisible();
  const hullBox = await hull.boundingBox();
  const tileBox = await tile.boundingBox();
  expect(hullBox).toBeTruthy();
  expect(tileBox).toBeTruthy();
  if (!hullBox || !tileBox) return;
  const span = axis === "x" ? hullBox.width : hullBox.height;
  const unit = axis === "x" ? tileBox.width : tileBox.height;
  expect(span).toBeGreaterThan(unit * tiles - 6);
  expect(span).toBeLessThan(unit * tiles + 10);
}

test("multi-tile sprites load and rotate on desktop and mobile", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.goto("/");
  await page.getByTestId("mode-hotseat").click();
  await expect(page.getByTestId("board")).toBeVisible();
  await expectSpritesLoaded(page);
  await expect(page.getByTestId("hull-p0-cruiser")).toHaveAttribute("data-length", "2");
  await expect(page.getByTestId("hull-p0-battleship")).toHaveAttribute("data-length", "3");
  await expect(page.getByTestId("hull-p0-battleship")).toHaveAttribute("data-heading", "N");
  await expectHullSpan(page, "p0-cruiser", 2, "y");
  await expectHullSpan(page, "p0-battleship", 3, "y");
  await expect(page.getByTestId("ship-p0-scout1")).toBeVisible();
  await expect(page.getByTestId("ship-p0-scout2")).toBeVisible();
  await expect(page.getByTestId("ship-p0-cruiser")).toBeVisible();
  await expect(page.getByTestId("ship-p0-battleship")).toBeVisible();
  await expectSpriteCentered(page, "p0-scout1", ["tile-2-11"]);
  await expectSpriteCentered(page, "p0-scout2", ["tile-4-11"]);
  await expectSpriteCentered(page, "p0-cruiser", ["tile-5-10", "tile-5-11"]);
  await expectSpriteCentered(page, "p0-battleship", ["tile-10-8", "tile-10-9", "tile-10-10"]);
  await page.screenshot({ path: path.join(artifacts, "desktop_multitile_vertical_v2e.png"), fullPage: true });

  await page.getByTestId("ship-p0-battleship").click();
  await page.getByTestId("turn-right").click();
  await expect(page.getByTestId("hull-p0-battleship")).toHaveAttribute("data-heading", "E");
  await expectHullSpan(page, "p0-battleship", 3, "x");
  await expectSpriteCentered(page, "p0-battleship", ["tile-9-9", "tile-10-9", "tile-11-9"]);
  await expect(page.locator(".smoke-trail")).toHaveCount(0);
  await page.screenshot({ path: path.join(artifacts, "desktop_battleship_centered_v2e.png"), fullPage: true });

  await page.getByTestId("end-turn").click();
  await page.getByTestId("handoff-continue").click();
  await page.getByTestId("end-turn").click();
  await page.getByTestId("handoff-continue").click();
  await page.getByTestId("ship-p0-cruiser").click();
  await expect(page.getByTestId("turn-left")).toBeEnabled();
  await page.getByTestId("turn-right").click();
  await expect(page.getByTestId("hull-p0-cruiser")).toHaveAttribute("data-heading", "E");
  await expectHullSpan(page, "p0-cruiser", 2, "x");
  await expectSpriteCentered(page, "p0-cruiser", ["tile-4-10", "tile-5-10"]);
  await page.screenshot({ path: path.join(artifacts, "desktop_cruiser_centered_v2e.png"), fullPage: true });

  await page.getByTestId("end-turn").click();
  await page.getByTestId("handoff-continue").click();
  await page.getByTestId("end-turn").click();
  await page.getByTestId("handoff-continue").click();
  await page.getByTestId("ship-p0-cruiser").click();
  await page.getByTestId("turn-right").click();
  await expect(page.getByTestId("hull-p0-cruiser")).toHaveAttribute("data-heading", "S");
  await expectSpriteCentered(page, "p0-cruiser", ["tile-5-9", "tile-5-10"]);
  await page.getByTestId("end-turn").click();
  await page.getByTestId("handoff-continue").click();
  await page.getByTestId("end-turn").click();
  await page.getByTestId("handoff-continue").click();
  await page.getByTestId("ship-p0-cruiser").click();
  await page.getByTestId("turn-right").click();
  await expect(page.getByTestId("hull-p0-cruiser")).toHaveAttribute("data-heading", "W");
  await expectSpriteCentered(page, "p0-cruiser", ["tile-5-10", "tile-6-10"]);

  await page.setViewportSize({ width: 390, height: 844 });
  await expectSpritesLoaded(page);
  await expectHullSpan(page, "p0-battleship", 3, "x");
  await expectHullSpan(page, "p0-cruiser", 2, "x");
  await expectSpriteCentered(page, "p0-battleship", ["tile-9-9", "tile-10-9", "tile-11-9"]);
  await expectSpriteCentered(page, "p0-cruiser", ["tile-5-10", "tile-6-10"]);
  await expect(page.getByTestId("ship-p0-scout1")).toBeVisible();
  await expect(page.getByTestId("ship-p0-scout2")).toBeVisible();
  await expect(page.getByTestId("ship-p0-cruiser")).toBeVisible();
  await expect(page.getByTestId("ship-p0-battleship")).toBeVisible();
  const mobileOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  expect(mobileOverflow).toBe(false);
  await page.screenshot({ path: path.join(artifacts, "mobile_multitile_centered_v2e.png"), fullPage: false });
});

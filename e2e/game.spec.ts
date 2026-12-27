import { expect, test } from "@playwright/test";
import path from "node:path";
import {
  clickFirstHighlight,
  hullInfo,
  islandSignature,
  startLocalMatch,
} from "./helpers";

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
  await startLocalMatch(page, "hotseat", 14);
  await expect(page.getByTestId("col-labels")).toContainText("A");
  await expect(page.getByTestId("row-labels")).toContainText("12");

  const battleship = await hullInfo(page, "p0-battleship");
  await page.getByTestId("ship-p0-battleship").click();
  await expect(page.locator(".tile.hl-move").first()).toBeVisible();
  await expect(page.getByTestId("turn-left")).toBeVisible();
  await page.screenshot({ path: path.join(artifacts, "desktop_move_highlights_v2b.png"), fullPage: true });
  await expect(page.getByTestId("shoot")).toBeDisabled();
  await page.getByTestId("mode-fire").click();
  await expect(page.getByTestId("status-line")).toContainText("Tap a red tile to aim");
  await expect(page.locator(".tile.hl-fire").first()).toBeVisible();
  await page.screenshot({ path: path.join(artifacts, "desktop_fire_highlights_v2.png"), fullPage: true });
  await clickFirstHighlight(page, "fire");
  await expect(page.getByTestId("aim-reticle")).toBeVisible();
  await expect(page.getByTestId("shoot")).toContainText("Shoot ·");
  await expect(page.getByTestId("marker-miss")).toHaveCount(0);
  await page.getByTestId("shoot").click();
  await expect(page.locator("[data-testid^='marker-']").first()).toBeVisible();
  await expect(page.getByTestId("event-log")).toContainText(/SPLASH|HIT|SUNK/);

  await expect(page.getByTestId("handoff")).toBeVisible();
  await expect(page.getByTestId("board")).toHaveCount(0);
  await page.screenshot({ path: path.join(artifacts, "hotseat_privacy_handoff_v2.png"), fullPage: true });

  await page.getByTestId("handoff-continue").click();
  await expect(page.getByTestId("board")).toBeVisible();
  await expect(page.locator(".smoke-trail").first()).toBeVisible();
  await expect(page.locator(".smoke-origin-tile")).toHaveCount(1);
  expect(battleship.tiles.length).toBe(3);
  await expect(page.locator(".tile.fog").first()).toBeVisible();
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
  await expect(p1.getByTestId("chart-tag")).toHaveText(await p2.getByTestId("chart-tag").innerText());

  await expect(p2.getByTestId("hull-p0-scout1")).toHaveCount(0);
  await expect(p1.getByTestId("ship-p0-scout1")).toBeVisible();

  const scoutStart = await hullInfo(p1, "p0-scout1");
  await p1.getByTestId("ship-p0-scout1").click();
  const destId = await clickFirstHighlight(p1, "move");
  await expect(p1.getByTestId("event-log")).toContainText("Scout 1 sailed");
  await expect(p1.getByTestId("hull-p0-scout1")).toBeVisible();
  await expect
    .poll(async () => {
      const scoutHull = await p1.getByTestId("hull-p0-scout1").boundingBox();
      const scoutTile = await p1.getByTestId(destId).boundingBox();
      if (!scoutHull || !scoutTile) return false;
      return (
        scoutHull.x >= scoutTile.x - 2 &&
        scoutHull.y >= scoutTile.y - 2 &&
        scoutHull.x + scoutHull.width <= scoutTile.x + scoutTile.width + 2 &&
        scoutHull.y + scoutHull.height <= scoutTile.y + scoutTile.height + 2
      );
    })
    .toBe(true);
  expect(scoutStart.tiles[0]).not.toBe(destId);
  const crimsonSeesScout = await p2.getByTestId("hull-p0-scout1").count();
  if (crimsonSeesScout === 0) {
    await expect(p2.getByTestId("ship-p0-scout1")).toHaveCount(0);
  }

  await p1.getByTestId("ship-p0-battleship").click();
  await p1.getByTestId("mode-fire").click();
  await clickFirstHighlight(p1, "fire");
  await expect(p1.getByTestId("aim-reticle")).toBeVisible();
  await expect(p1.getByTestId("shoot")).toBeEnabled();
  await p1.getByTestId("shoot").click();

  await expect(p2.locator(".smoke-trail").first()).toBeVisible();
  await expect(p2.getByTestId("event-log")).toContainText(/SPLASH|HIT|SUNK/);
  if ((await p2.getByTestId("hull-p0-battleship").count()) === 0) {
    await expect(p2.getByTestId("ship-p0-battleship")).toHaveCount(0);
  }
  await p2.screenshot({
    path: path.join(artifacts, "online_p2_fog_and_smoke_v2.png"),
    fullPage: true,
  });

  await host.close();
  await guest.close();
});

test("mobile viewport layout with ship selected", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await startLocalMatch(page, "ai");
  await expect(page.getByTestId("hud")).toBeVisible();
  await page.getByTestId("ship-p0-scout1").click();
  await expect(page.getByTestId("ship-p0-scout1")).toHaveClass(/selected/);
  await expect(page.locator(".tile.hl-move").first()).toBeVisible();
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
  await expect(page.locator(".tile.hl-fire").first()).toBeVisible();
  await expect(page.getByTestId("shoot")).toBeDisabled();
  await expect(page.getByTestId("status-line")).toContainText("Tap a red tile to aim");
  await clickFirstHighlight(page, "fire");
  await expect(page.getByTestId("aim-reticle")).toBeVisible();
  await expect(page.getByTestId("event-log")).not.toContainText("SPLASH");
  await page.getByTestId("shoot").click();
  await expect(page.getByTestId("event-log")).toContainText(/SPLASH|HIT|SUNK/);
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
  await expect(hull).toBeVisible();
  await expect
    .poll(async () => {
      const sprite = hull.locator("img.ship-sprite");
      const pips = hull.locator(".pips");
      const hullBox = await hull.boundingBox();
      const spriteBox = await sprite.boundingBox();
      const pipBox = await pips.boundingBox();
      const tiles = [];
      for (const id of tileIds) {
        const box = await page.getByTestId(id).boundingBox();
        if (box) tiles.push(box);
      }
      if (!hullBox || !spriteBox || !pipBox || tiles.length !== tileIds.length) return false;
      const minX = Math.min(...tiles.map((tile) => tile.x));
      const minY = Math.min(...tiles.map((tile) => tile.y));
      const maxX = Math.max(...tiles.map((tile) => tile.x + tile.width));
      const maxY = Math.max(...tiles.map((tile) => tile.y + tile.height));
      const cellCx = (minX + maxX) / 2;
      const cellCy = (minY + maxY) / 2;
      const spriteCx = spriteBox.x + spriteBox.width / 2;
      const spriteCy = spriteBox.y + spriteBox.height / 2;
      return (
        Math.abs(spriteCx - cellCx) < 1.5 &&
        Math.abs(spriteCy - cellCy) < 1.5 &&
        Math.abs(hullBox.x - minX) < 1.5 &&
        Math.abs(hullBox.y - minY) < 1.5 &&
        pipBox.y >= minY - 0.5 &&
        pipBox.y + pipBox.height <= maxY + 0.5
      );
    })
    .toBe(true);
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

async function turnIfAble(page: import("@playwright/test").Page, shipId: string): Promise<boolean> {
  await page.getByTestId(`ship-${shipId}`).click();
  const right = page.getByTestId("turn-right");
  const left = page.getByTestId("turn-left");
  if (await right.isEnabled()) {
    await right.click();
    return true;
  }
  if (await left.isEnabled()) {
    await left.click();
    return true;
  }
  return false;
}

test("multi-tile sprites load and rotate on desktop and mobile", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 860 });
  await startLocalMatch(page, "hotseat", 14);
  await expectSpritesLoaded(page);
  await expect(page.getByTestId("hull-p0-cruiser")).toHaveAttribute("data-length", "2");
  await expect(page.getByTestId("hull-p0-battleship")).toHaveAttribute("data-length", "3");
  const cruiser = await hullInfo(page, "p0-cruiser");
  const battleship = await hullInfo(page, "p0-battleship");
  const cruiserAxis = cruiser.heading === "E" || cruiser.heading === "W" ? "x" : "y";
  const battleshipAxis = battleship.heading === "E" || battleship.heading === "W" ? "x" : "y";
  await expectHullSpan(page, "p0-cruiser", 2, cruiserAxis);
  await expectHullSpan(page, "p0-battleship", 3, battleshipAxis);
  await expect(page.getByTestId("ship-p0-scout1")).toBeVisible();
  await expect(page.getByTestId("ship-p0-scout2")).toBeVisible();
  await expect(page.getByTestId("ship-p0-cruiser")).toBeVisible();
  await expect(page.getByTestId("ship-p0-battleship")).toBeVisible();
  await expectSpriteCentered(page, "p0-scout1", (await hullInfo(page, "p0-scout1")).tiles);
  await expectSpriteCentered(page, "p0-scout2", (await hullInfo(page, "p0-scout2")).tiles);
  await expectSpriteCentered(page, "p0-cruiser", cruiser.tiles);
  await expectSpriteCentered(page, "p0-battleship", battleship.tiles);
  await page.screenshot({ path: path.join(artifacts, "desktop_multitile_vertical_v2e.png"), fullPage: true });

  expect(await turnIfAble(page, "p0-battleship")).toBe(true);
  const turnedShip = await hullInfo(page, "p0-battleship");
  const turnedAxis = turnedShip.heading === "E" || turnedShip.heading === "W" ? "x" : "y";
  await expectHullSpan(page, "p0-battleship", 3, turnedAxis);
  await expectSpriteCentered(page, "p0-battleship", turnedShip.tiles);
  await page.waitForTimeout(360);
  await expect(page.locator(".smoke-trail")).toHaveCount(0);
  await page.screenshot({ path: path.join(artifacts, "desktop_battleship_centered_v2e.png"), fullPage: true });

  await page.getByTestId("hold-fire").click();
  await page.getByTestId("handoff-continue").click();
  await page.getByTestId("hold-fire").click();
  await page.getByTestId("handoff-continue").click();
  await page.getByTestId("ship-p0-cruiser").click();
  await expect(page.getByTestId("pivot-dot").first()).toBeVisible();
  expect(await turnIfAble(page, "p0-cruiser")).toBe(true);
  const turnedCruiser = await hullInfo(page, "p0-cruiser");
  await expectHullSpan(page, "p0-cruiser", 2, turnedCruiser.heading === "E" || turnedCruiser.heading === "W" ? "x" : "y");
  await expectSpriteCentered(page, "p0-cruiser", turnedCruiser.tiles);
  await page.waitForTimeout(360);
  await page.screenshot({ path: path.join(artifacts, "desktop_cruiser_centered_v2e.png"), fullPage: true });

  await page.setViewportSize({ width: 390, height: 844 });
  await expectSpritesLoaded(page);
  await expectHullSpan(page, "p0-battleship", 3, turnedAxis);
  await expectHullSpan(page, "p0-cruiser", 2, turnedCruiser.heading === "E" || turnedCruiser.heading === "W" ? "x" : "y");
  await expectSpriteCentered(page, "p0-battleship", turnedShip.tiles);
  await expectSpriteCentered(page, "p0-cruiser", turnedCruiser.tiles);
  await expect(page.getByTestId("ship-p0-scout1")).toBeVisible();
  await expect(page.getByTestId("ship-p0-scout2")).toBeVisible();
  await expect(page.getByTestId("ship-p0-cruiser")).toBeVisible();
  await expect(page.getByTestId("ship-p0-battleship")).toBeVisible();
  const mobileOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  expect(mobileOverflow).toBe(false);
  await page.screenshot({ path: path.join(artifacts, "mobile_multitile_centered_v2e.png"), fullPage: false });
});

test("undo restores a move or turn and locks after a shot", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await startLocalMatch(page, "ai");
  await expect(page.getByTestId("undo-move")).toBeDisabled();
  const scoutStart = await hullInfo(page, "p0-scout1");
  await page.getByTestId("ship-p0-scout1").click();
  await clickFirstHighlight(page, "move");
  await expect(page.getByTestId("event-log")).toContainText("Scout 1 sailed");
  await expect(page.getByTestId("status-line")).toContainText("Moved");
  await expect(page.getByTestId("undo-move")).toBeEnabled();
  const undoBox = await page.getByTestId("undo-move").boundingBox();
  const shootBox = await page.getByTestId("shoot").boundingBox();
  const holdBox = await page.getByTestId("hold-fire").boundingBox();
  expect(undoBox?.height ?? 0).toBeGreaterThanOrEqual(44);
  expect(shootBox?.height ?? 0).toBeGreaterThanOrEqual(44);
  expect(holdBox?.height ?? 0).toBeGreaterThanOrEqual(44);
  await page.screenshot({ path: path.join(artifacts, "mobile_undo_ready.png"), fullPage: false });
  await page.getByTestId("undo-move").click();
  await expect(page.getByTestId("undo-move")).toBeDisabled();
  await expectSpriteCentered(page, "p0-scout1", scoutStart.tiles);

  const battleshipStart = await hullInfo(page, "p0-battleship");
  expect(await turnIfAble(page, "p0-battleship")).toBe(true);
  await page.getByTestId("undo-move").click();
  await expect(page.getByTestId("hull-p0-battleship")).toHaveAttribute("data-heading", battleshipStart.heading);
  await expectSpriteCentered(page, "p0-battleship", battleshipStart.tiles);

  await page.getByTestId("ship-p0-scout1").click();
  await clickFirstHighlight(page, "move");
  await expect(page.getByTestId("undo-move")).toBeEnabled();
  await page.getByTestId("ship-p0-battleship").click();
  await page.getByTestId("mode-fire").click();
  await clickFirstHighlight(page, "fire");
  await expect(page.getByTestId("aim-reticle")).toBeVisible();
  await expect(page.getByTestId("shoot")).toContainText("Shoot ·");
  await expect(page.getByTestId("undo-move")).toBeEnabled();
  await page.screenshot({ path: path.join(artifacts, "mobile_aim_reticle_shoot.png"), fullPage: false });
  await page.getByTestId("undo-move").click();
  await expect(page.getByTestId("aim-reticle")).toHaveCount(0);
  await expectSpriteCentered(page, "p0-scout1", scoutStart.tiles);

  await page.getByTestId("ship-p0-battleship").click();
  await page.getByTestId("mode-fire").click();
  await clickFirstHighlight(page, "fire");
  await page.getByTestId("shoot").click();
  await expect(page.getByTestId("shot-tracer")).toBeVisible();
  await expect(page.locator("[data-testid^='marker-']").first()).toBeVisible();
  await expect(page.getByTestId("event-log")).toContainText(/SPLASH|HIT|SUNK/);
  await expect(page.getByTestId("undo-move")).toBeDisabled();
  await expect(page.locator(".hud h2")).toHaveText("Crimson Fleet acting");
  await expectSpriteCentered(page, "p0-battleship", battleshipStart.tiles);
  await page.screenshot({ path: path.join(artifacts, "mobile_fire_animation_undo_locked.png"), fullPage: false });
});

test("online multi-turn pass-off and reconnect restore the opponent turn", async ({ browser }) => {
  const host = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  const guest = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const p1 = await host.newPage();
  let p2 = await guest.newPage();

  await p1.goto("/");
  await p1.getByTestId("mode-create").click();
  const code = (await p1.getByTestId("room-code").innerText()).trim();
  await p2.goto(`/?room=${code}`);
  await expect(p1.getByTestId("board")).toBeVisible();
  await expect(p2.getByTestId("board")).toBeVisible();

  await p1.getByTestId("hold-fire").click();
  await expect(p2.getByTestId("hold-fire")).toBeEnabled();
  await expect(p2.locator(".hud h2")).toHaveText("Your orders");
  await p2.getByTestId("hold-fire").click();
  await expect(p1.getByTestId("hold-fire")).toBeEnabled();
  await expect(p1.locator(".hud h2")).toHaveText("Your orders");
  await p1.getByTestId("hold-fire").click();
  await expect(p2.locator(".hud h2")).toHaveText("Your orders");
  await p2.getByTestId("hold-fire").click();
  await expect(p1.getByTestId("hold-fire")).toBeEnabled();
  await expect(p1.locator(".hud h2")).toHaveText("Your orders");

  await p2.close();
  await expect(p1.getByTestId("board")).toBeVisible();
  await p1.getByTestId("hold-fire").click();
  await expect(p1.locator(".hud h2")).toHaveText("Crimson Fleet acting");

  p2 = await guest.newPage();
  await p2.goto(`/?room=${code}`);
  await expect(p2.getByTestId("board")).toBeVisible();
  await expect(p2.locator(".hud h2")).toHaveText("Your orders");
  await expect(p2.getByTestId("hold-fire")).toBeEnabled();
  await p2.screenshot({ path: path.join(artifacts, "online_reconnect_turn_restore.png"), fullPage: false });
  await p1.screenshot({ path: path.join(artifacts, "online_passoff_desktop.png"), fullPage: true });

  const revisionBefore = Number(await p1.getByTestId("play-screen").getAttribute("data-revision"));
  await p2.getByTestId("ship-p1-battleship").click();
  await p2.getByTestId("mode-fire").click();
  await clickFirstHighlight(p2, "fire");
  await expect(p2.getByTestId("aim-reticle")).toBeVisible();
  await expect(p2.getByTestId("shoot")).toContainText("Shoot ·");
  await expect(p2.locator("[data-testid^='marker-']")).toHaveCount(0);
  await p2.getByTestId("shoot").click();
  await expect(p1.locator(".hud h2")).toHaveText("Your orders");
  await expect(p1.locator(".smoke-trail").first()).toBeVisible();
  await expect
    .poll(async () => Number(await p1.getByTestId("play-screen").getAttribute("data-revision")))
    .toBe(revisionBefore + 1);
  await p1.screenshot({ path: path.join(artifacts, "online_shoot_turn_pass.png"), fullPage: true });

  await host.close();
  await guest.close();
});

async function expectShootIsRed(page: import("@playwright/test").Page, enabled: boolean) {
  const shoot = page.getByTestId("shoot");
  await expect(shoot).toBeVisible();
  const colors = await shoot.evaluate((el) => {
    const style = getComputedStyle(el);
    return { background: style.backgroundColor, color: style.color, font: getComputedStyle(document.body).fontFamily };
  });
  expect(colors.font).toMatch(/Space Grotesk/);
  const channels = colors.background.match(/\d+/g)?.map(Number) ?? [];
  expect(channels[0] ?? 0).toBeGreaterThan(channels[1] ?? 0);
  expect(channels[0] ?? 0).toBeGreaterThan(channels[2] ?? 0);
  if (enabled) {
    expect(colors.background).toBe("rgb(220, 38, 38)");
    expect(colors.color).toBe("rgb(255, 255, 255)");
  }
}

test("late-game ships still move and shoot after a sink", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.goto("/?scenario=late-game");
  await expect(page.getByTestId("board")).toBeVisible();
  await expect(page.getByTestId("ship-p0-battleship")).toHaveClass(/selected/);
  await expect(page.getByTestId("tile-6-7")).toHaveClass(/hl-move/);
  await page.getByTestId("tile-6-7").click();
  await expect(page.getByTestId("event-log")).toContainText("Battleship sailed");
  await page.getByTestId("mode-fire").click();
  await page.getByTestId("tile-6-4").click();
  await expect(page.getByTestId("aim-reticle")).toBeVisible();
  await expectShootIsRed(page, true);
  await page.screenshot({ path: path.join(artifacts, "desktop_late_game_red_shoot.png"), fullPage: true });
  await page.getByTestId("shoot").click();
  await expect(page.getByTestId("handoff")).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/?scenario=sink-selection");
  await expect(page.getByTestId("board")).toBeVisible();
  await page.getByTestId("ship-p1-battleship").click();
  await page.getByTestId("mode-fire").click();
  await page.getByTestId("tile-1-6").click();
  await expectShootIsRed(page, true);
  await page.getByTestId("shoot").click();
  await expect(page.getByTestId("handoff")).toBeVisible();
  await page.getByTestId("handoff-continue").click();
  await expect(page.getByTestId("ship-p0-scout1")).toHaveCount(0);
  await expect(page.getByTestId("ship-p0-battleship")).toHaveClass(/selected/);
  await expect(page.getByTestId("tile-6-8")).toHaveClass(/hl-move/);
  await page.getByTestId("tile-6-8").click();
  await expect(page.getByTestId("event-log")).toContainText("Battleship sailed");
  await page.getByTestId("mode-fire").click();
  await expect(page.getByTestId("shoot")).toBeDisabled();
  await expectShootIsRed(page, false);
  const aimTile = page.locator(".tile.hl-fire").first();
  await aimTile.click();
  await expect(page.getByTestId("shoot")).toBeEnabled();
  await page.screenshot({ path: path.join(artifacts, "mobile_late_game_after_sink.png"), fullPage: false });
  await page.getByTestId("shoot").click();
  await expect(page.getByTestId("handoff")).toBeVisible();
});

test("battleship center pivot and cruiser stern preview stay aligned", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 860 });
  await startLocalMatch(page, "hotseat", 14);
  await page.getByTestId("ship-p0-battleship").click();
  await page.getByTestId("pivot-mid").click();
  await expect(page.getByTestId("pivot-dot").first()).toBeVisible();
  const pivotBefore = await page.getByTestId("hull-p0-battleship").getAttribute("data-pivot");
  expect(pivotBefore).toBeTruthy();
  const turned = (await page.getByTestId("turn-right").isEnabled()) ? "turn-right" : "turn-left";
  await expect(page.getByTestId(turned === "turn-right" ? "turn-preview-right" : "turn-preview-left")).toContainText(
    turned === "turn-right" ? "Turn Right" : "Turn Left",
  );
  const [px, py] = (pivotBefore ?? "0,0").split(",");
  const centerBefore = await page.getByTestId(`tile-${px}-${py}`).boundingBox();
  await page.getByTestId(turned).click();
  await expect(page.getByTestId("hull-p0-battleship")).toHaveAttribute("data-pivot", pivotBefore ?? "");
  const afterTurn = await hullInfo(page, "p0-battleship");
  await expectSpriteCentered(page, "p0-battleship", afterTurn.tiles);
  await page.waitForTimeout(360);
  const centerAfter = await page.getByTestId(`tile-${px}-${py}`).boundingBox();
  const hull = await page.getByTestId("hull-p0-battleship").boundingBox();
  expect(centerBefore && centerAfter && hull).toBeTruthy();
  if (centerBefore && centerAfter && hull) {
    expect(Math.abs(centerBefore.x - centerAfter.x)).toBeLessThan(1);
    expect(Math.abs(hull.x + hull.width / 2 - (centerAfter.x + centerAfter.width / 2))).toBeLessThan(2);
    expect(Math.abs(hull.y + hull.height / 2 - (centerAfter.y + centerAfter.height / 2))).toBeLessThan(2);
  }
  await page.screenshot({ path: path.join(artifacts, "desktop_battleship_center_pivot.png"), fullPage: true });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByTestId("hold-fire").click();
  await page.getByTestId("handoff-continue").click();
  await page.getByTestId("hold-fire").click();
  await page.getByTestId("handoff-continue").click();
  await page.getByTestId("ship-p0-cruiser").click();
  await expect(page.getByTestId("pivot-dot").first()).toBeVisible();
  const leftPreview = page.getByTestId("turn-preview-left");
  const rightPreview = page.getByTestId("turn-preview-right");
  if ((await leftPreview.count()) > 0) await expect(leftPreview).toContainText("Turn Left");
  if ((await rightPreview.count()) > 0) await expect(rightPreview).toContainText("Turn Right");
  expect((await leftPreview.count()) + (await rightPreview.count())).toBeGreaterThan(0);
  await page.waitForTimeout(50);
  await page.screenshot({ path: path.join(artifacts, "mobile_cruiser_pivot_preview.png"), fullPage: false });
  expect(await turnIfAble(page, "p0-cruiser")).toBe(true);
  const cruiserAfter = await hullInfo(page, "p0-cruiser");
  await expectSpriteCentered(page, "p0-cruiser", cruiserAfter.tiles);
  const bodyFont = await page.evaluate(() => getComputedStyle(document.body).fontFamily);
  expect(bodyFont).toMatch(/Space Grotesk/);
  const coordFont = await page.getByTestId("col-labels").evaluate((el) => getComputedStyle(el).fontFamily);
  expect(coordFont).toMatch(/JetBrains Mono/);
});

test("selectable pivot and end-landing sails work on phone and desktop", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.goto("/?scenario=late-game");
  await expect(page.getByTestId("board")).toBeVisible();
  await page.getByTestId("ship-p0-battleship").click();
  await expect(page.getByTestId("pivot-selector")).toBeVisible();
  await page.getByTestId("tile-6-8").click();
  await expect(page.getByTestId("hull-p0-battleship")).toBeVisible();
  await expect(page.getByTestId("pivot-bow")).toHaveClass(/active/);
  await expect(page.getByTestId("pivot-dot").first()).toBeVisible();
  const leftPreview = page.getByTestId("turn-preview-left");
  const rightPreview = page.getByTestId("turn-preview-right");
  expect((await leftPreview.count()) + (await rightPreview.count())).toBeGreaterThan(0);
  await page.screenshot({ path: path.join(artifacts, "desktop_battleship_bow_pivot.png"), fullPage: true });

  await page.getByTestId("pivot-stern").click();
  await expect(page.getByTestId("pivot-stern")).toHaveClass(/active/);
  await page.screenshot({ path: path.join(artifacts, "desktop_battleship_stern_pivot.png"), fullPage: true });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/?scenario=late-game");
  await expect(page.getByTestId("board")).toBeVisible();
  await page.getByTestId("ship-p0-battleship").click();
  await page.getByTestId("tile-6-8").click();
  await expect(page.getByTestId("pivot-bow")).toHaveClass(/active/);
  await page.screenshot({ path: path.join(artifacts, "mobile_battleship_bow_pivot.png"), fullPage: false });

  const before = await hullInfo(page, "p0-battleship");
  await expect(page.getByTestId("tile-6-7")).toHaveAttribute("data-land", "bow");
  await expect(page.getByTestId("tile-6-11")).toHaveAttribute("data-land", "stern");
  await page.screenshot({ path: path.join(artifacts, "mobile_forward_reverse_highlights.png"), fullPage: false });
  await page.getByTestId("tile-6-11").click();
  const after = await hullInfo(page, "p0-battleship");
  expect(after.heading).toBe(before.heading);
  expect(after.tiles.at(-1)).toBe("tile-6-11");
  await expect(page.getByTestId("undo-move")).toBeEnabled();
  await page.screenshot({ path: path.join(artifacts, "mobile_stern_landing_move.png"), fullPage: false });
  await page.getByTestId("undo-move").click();
  const restored = await hullInfo(page, "p0-battleship");
  expect(restored.bow).toEqual(before.bow);

  await page.setViewportSize({ width: 1280, height: 860 });
  await page.goto("/?scenario=late-game");
  await expect(page.getByTestId("board")).toBeVisible();
  await page.getByTestId("ship-p0-battleship").click();
  await expect(page.getByTestId("tile-6-7")).toHaveAttribute("data-land", "bow");
  await expect(page.getByTestId("tile-6-11")).toHaveAttribute("data-land", "stern");
  const deskBefore = await hullInfo(page, "p0-battleship");
  await page.getByTestId("tile-6-7").hover();
  await expect(page.getByTestId("sail-preview")).toBeVisible();
  await page.getByTestId("tile-6-7").click();
  const deskAfter = await hullInfo(page, "p0-battleship");
  expect(deskAfter.heading).toBe(deskBefore.heading);
  expect(deskAfter.tiles[0]).toBe("tile-6-7");
  await page.screenshot({ path: path.join(artifacts, "desktop_bow_landing_move.png"), fullPage: true });
});

test("fresh matches show different charts, flags, and starting fleets", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await startLocalMatch(page, "hotseat", 11);
  const firstTag = await page.getByTestId("chart-tag").innerText();
  const firstIslands = await islandSignature(page);
  const firstFlag = await page.getByTestId("flag-0").evaluate((el) => `${(el as HTMLElement).style.gridColumn},${(el as HTMLElement).style.gridRow}`);
  const firstFleet = [
    await hullInfo(page, "p0-scout1"),
    await hullInfo(page, "p0-cruiser"),
    await hullInfo(page, "p0-battleship"),
  ]
    .map((hull) => `${hull.bow.x},${hull.bow.y},${hull.heading}`)
    .join("|");
  await page.screenshot({ path: path.join(artifacts, "mobile_random_chart_a.png"), fullPage: false });

  await page.setViewportSize({ width: 1280, height: 860 });
  await startLocalMatch(page, "hotseat", 28);
  const secondTag = await page.getByTestId("chart-tag").innerText();
  const secondIslands = await islandSignature(page);
  const secondFlag = await page.getByTestId("flag-0").evaluate((el) => `${(el as HTMLElement).style.gridColumn},${(el as HTMLElement).style.gridRow}`);
  const secondFleet = [
    await hullInfo(page, "p0-scout1"),
    await hullInfo(page, "p0-cruiser"),
    await hullInfo(page, "p0-battleship"),
  ]
    .map((hull) => `${hull.bow.x},${hull.bow.y},${hull.heading}`)
    .join("|");
  await page.screenshot({ path: path.join(artifacts, "desktop_random_chart_b.png"), fullPage: true });

  expect(firstTag).not.toBe(secondTag);
  expect(firstIslands).not.toBe(secondIslands);
  expect(`${firstFlag}|${firstFleet}`).not.toBe(`${secondFlag}|${secondFleet}`);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  expect(overflow).toBe(false);
});

async function fireAt(page: import("@playwright/test").Page, shipId: string, tile: string) {
  await page.getByTestId(`ship-${shipId}`).click();
  await page.getByTestId("mode-fire").click();
  await page.getByTestId(tile).click();
  await expect(page.getByTestId("aim-reticle")).toBeVisible();
  await page.getByTestId("shoot").click();
}

test("sink explosion, splash banners, and hot-seat victim banner", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/?scenario=sink-selection");
  await expect(page.getByTestId("board")).toBeVisible();
  await fireAt(page, "p1-battleship", "tile-1-6");
  await expect(page.getByTestId("sink-explosion").first()).toBeVisible();
  await expect(page.locator('[data-testid="hull-p0-scout1"], [data-testid="hull-sinking-p0-scout1"]')).toBeVisible();
  await expect(page.getByTestId("sink-banner")).toBeVisible();
  await expect(page.getByTestId("sink-banner")).toHaveText("You sunk my Scout 1!");
  await expect(page.getByTestId("sink-banner")).toBeInViewport();
  await page.screenshot({ path: path.join(artifacts, "mobile_sink_shooter_banner.png"), fullPage: false });
  await expect(page.getByTestId("handoff")).toBeVisible();
  await page.getByTestId("handoff-continue").click();
  await expect(page.getByTestId("sink-explosion").first()).toBeVisible();
  await expect(page.getByTestId("sink-banner")).toBeVisible();
  await expect(page.getByTestId("sink-banner")).toHaveText("Your Scout 1 was sunk!");
  await expect(page.getByTestId("sink-banner")).toBeInViewport();
  await page.screenshot({ path: path.join(artifacts, "mobile_sink_victim_banner.png"), fullPage: false });

  await page.setViewportSize({ width: 1280, height: 860 });
  await page.goto("/?scenario=sink-selection");
  await expect(page.getByTestId("board")).toBeVisible();
  await fireAt(page, "p1-battleship", "tile-1-6");
  await expect(page.getByTestId("sink-explosion").first()).toBeVisible();
  await expect(page.locator('[data-testid="hull-p0-scout1"], [data-testid="hull-sinking-p0-scout1"]')).toBeVisible();
  await expect(page.getByTestId("sink-banner")).toBeVisible();
  await expect(page.getByTestId("sink-banner")).toHaveText("You sunk my Scout 1!");
  await expect(page.getByTestId("sink-banner")).toBeInViewport();
  await page.screenshot({ path: path.join(artifacts, "desktop_sink_shooter_banner.png"), fullPage: true });
  await expect(page.getByTestId("handoff")).toBeVisible();
  await page.getByTestId("handoff-continue").click();
  await expect(page.getByTestId("sink-explosion").first()).toBeVisible();
  await expect(page.getByTestId("sink-banner")).toBeVisible();
  await expect(page.getByTestId("sink-banner")).toHaveText("Your Scout 1 was sunk!");
  await expect(page.getByTestId("sink-banner")).toBeInViewport();
  await page.screenshot({ path: path.join(artifacts, "desktop_sink_victim_banner.png"), fullPage: true });
});

test("winning sink plays the banner then the win or lose overlay", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/?scenario=final-sink");
  await expect(page.getByTestId("board")).toBeVisible();
  await fireAt(page, "p0-battleship", "tile-1-6");
  await expect(page.getByTestId("sink-banner")).toHaveText("You sunk my Scout 1!");
  await expect(page.getByTestId("victory")).toHaveCount(0);
  await expect(page.getByTestId("victory")).toBeVisible();
  await expect(page.getByTestId("victory")).toContainText("VICTORY!");
  await expect(page.getByTestId("outcome-reason")).toHaveText("Enemy Fleet Sunk");
  await expect(page.getByTestId("outcome-rematch")).toBeVisible();
  await expect(page.getByTestId("outcome-lobby")).toBeVisible();
  await page.screenshot({ path: path.join(artifacts, "mobile_win_overlay.png"), fullPage: false });

  await page.setViewportSize({ width: 1280, height: 860 });
  await page.goto("/?scenario=final-sink");
  await expect(page.getByTestId("board")).toBeVisible();
  await fireAt(page, "p0-battleship", "tile-1-6");
  await expect(page.getByTestId("sink-banner")).toHaveText("You sunk my Scout 1!");
  await expect(page.getByTestId("victory")).toBeVisible();
  await expect(page.getByTestId("victory")).toContainText("VICTORY!");
  await page.screenshot({ path: path.join(artifacts, "desktop_win_overlay.png"), fullPage: true });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/?scenario=hotseat-win");
  await expect(page.getByTestId("board")).toBeVisible();
  await fireAt(page, "p0-battleship", "tile-1-6");
  await expect(page.getByTestId("sink-banner")).toHaveText("You sunk my Scout 1!");
  await expect(page.getByTestId("victory")).toBeVisible();
  await expect(page.getByTestId("victory")).toContainText("Azure Victory!");
  await page.screenshot({ path: path.join(artifacts, "mobile_hotseat_win_overlay.png"), fullPage: false });

  await page.setViewportSize({ width: 1280, height: 860 });
  await page.goto("/?scenario=defeat");
  await expect(page.getByTestId("board")).toBeVisible();
  await expect(page.getByTestId("sink-banner")).toHaveText("Your Scout 1 was sunk!", { timeout: 8000 });
  await expect(page.getByTestId("defeat")).toHaveCount(0);
  await expect(page.getByTestId("defeat")).toBeVisible();
  await expect(page.getByTestId("defeat")).toContainText("DEFEAT");
  await expect(page.getByTestId("outcome-reason")).toHaveText("Your Fleet Was Sunk");
  await page.screenshot({ path: path.join(artifacts, "desktop_lose_overlay.png"), fullPage: true });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/?scenario=defeat");
  await expect(page.getByTestId("board")).toBeVisible();
  await expect(page.getByTestId("sink-banner")).toHaveText("Your Scout 1 was sunk!", { timeout: 8000 });
  await expect(page.getByTestId("defeat")).toBeVisible();
  await expect(page.getByTestId("defeat")).toContainText("DEFEAT");
  await expect(page.getByTestId("outcome-rematch")).toBeVisible();
  await expect(page.getByTestId("outcome-lobby")).toBeVisible();
  await page.screenshot({ path: path.join(artifacts, "mobile_lose_overlay.png"), fullPage: false });
});

async function expectNoHorizontalOverflow(page: import("@playwright/test").Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  expect(overflow).toBe(false);
}

async function expectShipsAnchored(page: import("@playwright/test").Page) {
  const problems = await page.evaluate(() => {
    const board = document.querySelector("[data-testid='board']")?.getBoundingClientRect();
    const hud = document.querySelector("[data-testid='hud']")?.getBoundingClientRect();
    const delta: Record<string, [number, number]> = { N: [0, -1], E: [1, 0], S: [0, 1], W: [-1, 0] };
    const issues: string[] = [];
    for (const hull of document.querySelectorAll<HTMLElement>("[data-hull-id]")) {
      if (hull.classList.contains("sinking")) continue;
      const sprite = hull.querySelector("img.ship-sprite");
      const bow = hull.dataset.bow ?? "";
      const heading = hull.dataset.heading ?? "N";
      const length = Number(hull.dataset.length ?? "1");
      const [x, y] = bow.split(",").map(Number);
      const step = delta[heading] ?? [0, 0];
      const cells: DOMRect[] = [];
      for (let i = 0; i < length; i++) {
        const tile = document.querySelector(`[data-testid="tile-${x - step[0] * i}-${y - step[1] * i}"]`);
        if (tile) cells.push(tile.getBoundingClientRect());
      }
      if (!sprite || cells.length !== length) {
        issues.push(`${hull.dataset.hullId} missing sprite or cells`);
        continue;
      }
      const box = sprite.getBoundingClientRect();
      const union = {
        left: Math.min(...cells.map((cell) => cell.left)),
        top: Math.min(...cells.map((cell) => cell.top)),
        right: Math.max(...cells.map((cell) => cell.right)),
        bottom: Math.max(...cells.map((cell) => cell.bottom)),
      };
      const tol = 3;
      if (
        box.left < union.left - tol ||
        box.top < union.top - tol ||
        box.right > union.right + tol ||
        box.bottom > union.bottom + tol
      ) {
        issues.push(
          `${hull.dataset.hullId} sprite ${Math.round(box.left)},${Math.round(box.top)} outside cells ${Math.round(union.left)},${Math.round(union.top)}-${Math.round(union.right)},${Math.round(union.bottom)}`,
        );
      }
      if (
        board &&
        (box.left < board.left - tol ||
          box.top < board.top - tol ||
          box.right > board.right + tol ||
          box.bottom > board.bottom + tol)
      ) {
        issues.push(`${hull.dataset.hullId} sprite overflows the board`);
      }
      if (hud && box.bottom > hud.top + tol && box.top < hud.bottom && box.right > hud.left && box.left < hud.right) {
        issues.push(`${hull.dataset.hullId} sprite overlaps the orders panel`);
      }
    }
    return issues;
  });
  expect(problems).toEqual([]);
}

async function expectLabelUnclipped(page: import("@playwright/test").Page, testId: string) {
  const label = page.getByTestId(testId).locator(".turn-ghost-label");
  await expect(label).toBeVisible();
  const box = await label.boundingBox();
  const board = await page.locator(".board-wrap").boundingBox();
  expect(box).toBeTruthy();
  expect(board).toBeTruthy();
  if (!box || !board) return;
  expect(box.width).toBeGreaterThan(48);
  expect(box.x).toBeGreaterThanOrEqual(board.x - 1);
  expect(box.y).toBeGreaterThanOrEqual(board.y - 1);
  expect(box.x + box.width).toBeLessThanOrEqual(board.x + board.width + 1);
  expect(box.y + box.height).toBeLessThanOrEqual(board.y + board.height + 1);
  const clipped = await label.evaluate((el) => el.scrollWidth > el.clientWidth + 1);
  expect(clipped).toBe(false);
  await expect(label).toHaveText(/Turn (Left|Right)/);
}

test("solo vs AI pacing, turn labels, and rematch", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text());
  });

  for (const viewport of [
    { width: 390, height: 844 },
    { width: 1280, height: 860 },
  ]) {
    await page.setViewportSize(viewport);
    await startLocalMatch(page, "ai", 12);
    await expect(page.getByTestId("ship-p0-cruiser")).toBeVisible();
    await page.getByTestId("ship-p0-battleship").click();
    const leftPreview = page.getByTestId("turn-preview-left");
    const rightPreview = page.getByTestId("turn-preview-right");
    await expect(leftPreview.or(rightPreview).first()).toBeVisible();
    if (viewport.width === 390) {
      await page.locator(".play-grid").evaluate((el) => {
        el.scrollTop = 0;
      });
    }
    await expectShipsAnchored(page);
    if (await leftPreview.count()) await expectLabelUnclipped(page, "turn-preview-left");
    if (await rightPreview.count()) await expectLabelUnclipped(page, "turn-preview-right");
    await page.screenshot({
      path: path.join(
        artifacts,
        viewport.width === 390 ? "mobile_turn_labels_unclipped.png" : "desktop_solo_ai_turn_labels.png",
      ),
      fullPage: viewport.width !== 390,
    });

    await page.getByTestId("mode-fire").click();
    await clickFirstHighlight(page, "fire");
    await page.getByTestId("shoot").click();
    await expect(page.getByTestId("status-line")).toContainText("Crimson fleet is maneuvering", { timeout: 4000 });
    await expect(page.locator(".smoke-trail").first()).toBeVisible({ timeout: 8000 });
    await expect(page.getByTestId("status-line")).not.toContainText("Crimson fleet is maneuvering", { timeout: 10000 });
    await page.screenshot({
      path: path.join(artifacts, viewport.width === 390 ? "mobile_solo_ai.png" : "desktop_solo_ai.png"),
      fullPage: viewport.width !== 390,
    });
    await expectNoHorizontalOverflow(page);

    await page.goto("/?scenario=final-sink");
    await fireAt(page, "p0-battleship", "tile-1-6");
    await expect(page.getByTestId("victory")).toBeVisible();
    const finishedChart = await page.getByTestId("chart-tag").innerText();
    await page.getByTestId("outcome-rematch").click();
    await expect(page.getByTestId("board")).toBeVisible();
    await expect(page.getByTestId("victory")).toHaveCount(0);
    await expect(page.getByTestId("sink-banner")).toHaveCount(0);
    await expect(page.getByTestId("chart-tag")).not.toHaveText(finishedChart);
    await expect(page.getByTestId("ship-p0-scout1")).toBeVisible();
  }
  expect(errors).toEqual([]);
});

test("hot-seat rematch starts a fresh chart after victory", async ({ page }) => {
  for (const viewport of [
    { width: 390, height: 844 },
    { width: 1280, height: 860 },
  ]) {
    await page.setViewportSize(viewport);
    await page.goto("/?scenario=hotseat-win");
    await expect(page.getByTestId("board")).toBeVisible();
    const chartBefore = await page.getByTestId("chart-tag").innerText();
    await fireAt(page, "p0-battleship", "tile-1-6");
    await expect(page.getByTestId("sink-banner")).toHaveText("You sunk my Scout 1!");
    await expect(page.getByTestId("victory")).toBeVisible();
    await expect(page.getByTestId("victory")).toContainText("Azure Victory!");
    await page.screenshot({
      path: path.join(artifacts, viewport.width === 390 ? "mobile_hotseat_handoff_ready.png" : "desktop_hotseat_victory.png"),
      fullPage: viewport.width !== 390,
    });
    await page.getByTestId("outcome-rematch").click();
    await expect(page.getByTestId("board")).toBeVisible();
    await expect(page.getByTestId("victory")).toHaveCount(0);
    await expect(page.getByTestId("handoff")).toHaveCount(0);
    await expect(page.getByTestId("chart-tag")).not.toHaveText(chartBefore);
    await expect(page.getByTestId("ship-p0-battleship")).toBeVisible();
    await expectNoHorizontalOverflow(page);
  }
});

test("online invite join, play, and in-room rematch", async ({ browser }) => {
  for (const viewport of [
    { width: 1280, height: 860 },
    { width: 390, height: 844 },
  ]) {
    const host = await browser.newContext({ viewport });
    const guest = await browser.newContext({ viewport });
    const p1 = await host.newPage();
    const p2 = await guest.newPage();
    const errors: string[] = [];
    for (const page of [p1, p2]) {
      page.on("pageerror", (error) => errors.push(error.message));
      page.on("console", (msg) => {
        if (msg.type() === "error") errors.push(msg.text());
      });
    }

    await p1.goto("/?scenario=online-final-sink");
    await p1.getByTestId("mode-create").click();
    await expect(p1.getByTestId("waiting-room")).toBeVisible();
    await expect(p1.getByTestId("waiting-status")).toContainText("Waiting for the other captain");
    const code = (await p1.getByTestId("room-code").innerText()).trim();
    await expect(p1.getByTestId("share-invite")).toBeVisible();
    await expect(p1.getByTestId("copy-link")).toHaveText("Copy Invite Link");
    await p1.screenshot({
      path: path.join(artifacts, viewport.width === 390 ? "mobile_online_waiting.png" : "desktop_online_waiting.png"),
      fullPage: viewport.width !== 390,
    });

    await p2.goto(`/?room=${code}`);
    await expect(p1.getByTestId("board")).toBeVisible();
    await expect(p2.getByTestId("board")).toBeVisible();
    await fireAt(p1, "p0-battleship", "tile-1-6");
    await expect(p1.getByTestId("sink-banner")).toHaveText("You sunk my Scout 1!");
    await expect(p2.getByTestId("sink-banner")).toHaveText("Your Scout 1 was sunk!");
    await expect(p1.getByTestId("victory")).toBeVisible();
    await expect(p2.getByTestId("defeat")).toBeVisible();

    const chartBefore = await p1.getByTestId("chart-tag").innerText();
    await p1.getByTestId("outcome-rematch").click();
    await expect(p1.getByTestId("rematch-status")).toHaveText("Waiting for opponent to accept rematch…");
    await expect(p2.getByTestId("rematch-status")).toHaveText("Opponent wants a rematch!");
    await p1.screenshot({
      path: path.join(artifacts, viewport.width === 390 ? "mobile_online_rematch.png" : "desktop_online_rematch.png"),
      fullPage: viewport.width !== 390,
    });
    await p2.getByTestId("outcome-rematch").click();
    await expect(p1.getByTestId("victory")).toHaveCount(0);
    await expect(p2.getByTestId("defeat")).toHaveCount(0);
    await expect(p1.getByTestId("board")).toBeVisible();
    await expect(p2.getByTestId("board")).toBeVisible();
    await expect(p1.getByTestId("chart-tag")).not.toHaveText(chartBefore);
    await expect(p1.getByTestId("chart-tag")).toHaveText(await p2.getByTestId("chart-tag").innerText());
    await expect(p1.getByTestId("ship-p0-scout1")).toBeVisible();
    await expectNoHorizontalOverflow(p1);
    await expectNoHorizontalOverflow(p2);
    expect(errors).toEqual([]);

    await host.close();
    await guest.close();
  }
});

test("mobile ship sprites stay anchored while the board scrolls", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await startLocalMatch(page, "ai", 12);
  await expect(page.getByTestId("hull-p0-battleship")).toBeVisible();
  await expectShipsAnchored(page);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);

  await page.getByTestId("ship-p0-battleship").click();
  await expect(page.getByTestId("turn-preview-right").or(page.getByTestId("turn-preview-left")).first()).toBeVisible();
  await expectShipsAnchored(page);

  await page.locator(".play-grid").evaluate((el) => {
    el.scrollTop = 0;
  });
  await expectShipsAnchored(page);
  const board = await page.getByTestId("board").boundingBox();
  expect(board).toBeTruthy();
  if (board) {
    expect(board.y).toBeGreaterThanOrEqual(0);
    expect(board.y + board.height).toBeLessThanOrEqual(844);
  }

  await page.locator(".play-grid").evaluate((el) => {
    el.scrollTop = 140;
  });
  await expectShipsAnchored(page);
  await page.evaluate(() => window.scrollTo(0, 80));
  await expectShipsAnchored(page);
});

test("lobby mode cards stay balanced on phone and desktop", async ({ page }) => {
  for (const viewport of [
    { width: 390, height: 844 },
    { width: 1280, height: 860 },
  ]) {
    await page.setViewportSize(viewport);
    await page.goto("/");
    await expect(page.getByTestId("mode-hotseat")).toContainText("Pass-and-play");
    await expect(page.getByTestId("mode-ai")).toContainText("Azure Fleet");
    await expect(page.getByTestId("mode-create")).toContainText("invite link");
    await expectJoinControlsInsideCard(page);
    await expectNoHorizontalOverflow(page);
    await page.screenshot({
      path: path.join(artifacts, viewport.width === 390 ? "mobile_lobby_polish.png" : "desktop_lobby_polish.png"),
      fullPage: true,
    });
  }
});

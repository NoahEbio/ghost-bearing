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
  await page.screenshot({ path: path.join(artifacts, "lobby_sea_battle.png"), fullPage: true });

  await page.setViewportSize({ width: 390, height: 844 });
  await expectJoinControlsInsideCard(page);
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
  await expect(page.getByTestId("tile-9-10")).toHaveClass(/hl-move/);
  await page.screenshot({ path: path.join(artifacts, "desktop_move_highlights.png"), fullPage: true });
  await page.getByTestId("mode-fire").click();
  await expect(page.getByTestId("tile-9-6")).toHaveClass(/hl-fire/);
  await page.screenshot({ path: path.join(artifacts, "desktop_fire_highlights.png"), fullPage: true });
  await page.getByTestId("tile-9-6").click();
  await expect(page.getByTestId("marker-miss")).toBeVisible();
  await expect(page.getByTestId("event-log")).toContainText("SPLASH at J7");
  await page.getByTestId("end-turn").click();

  await expect(page.getByTestId("handoff")).toBeVisible();
  await expect(page.getByTestId("board")).toHaveCount(0);
  await page.screenshot({ path: path.join(artifacts, "hotseat_privacy_handoff.png"), fullPage: true });

  await page.getByTestId("handoff-continue").click();
  await expect(page.getByTestId("board")).toBeVisible();
  await expect(page.locator(".smoke-trail")).toHaveCount(6);
  await expect(page.getByTestId("tile-9-11")).toHaveClass(/smoke-origin-tile/);
  await expect(page.getByTestId("tile-2-11")).toHaveClass(/fog/);
  await page.screenshot({
    path: path.join(artifacts, "desktop_smoke_trail_fog.png"),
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
  await p1.screenshot({ path: path.join(artifacts, "online_waiting_room.png"), fullPage: true });

  await p2.goto(`/?room=${code}`);
  await p2.getByTestId("join-room").click();
  await expect(p1.getByTestId("board")).toBeVisible();
  await expect(p2.getByTestId("board")).toBeVisible();

  await expect(p2.getByTestId("ship-p0-scout")).toHaveCount(0);
  await expect(p1.getByTestId("ship-p0-scout")).toBeVisible();

  await p1.getByTestId("ship-p0-scout").click();
  await p1.getByTestId("tile-2-8").click();
  await expect(p1.getByTestId("tile-2-8").locator(".ship")).toBeVisible();
  await expect(p2.getByTestId("ship-p0-scout")).toHaveCount(0);

  await p1.getByTestId("ship-p0-battleship").click();
  await p1.getByTestId("mode-fire").click();
  await p1.getByTestId("tile-9-6").click();
  await p1.getByTestId("end-turn").click();

  await expect(p2.locator(".smoke-trail")).toHaveCount(6);
  await expect(p2.getByTestId("event-log")).toContainText("SPLASH at J7");
  await expect(p2.getByTestId("ship-p0-battleship")).toHaveCount(0);
  await p2.screenshot({
    path: path.join(artifacts, "online_p2_fog_and_smoke.png"),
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
  await page.getByTestId("ship-p0-scout").click();
  await expect(page.getByTestId("ship-p0-scout")).toHaveClass(/selected/);
  await expect(page.getByTestId("tile-2-8")).toHaveClass(/hl-move/);
  await expect(page.getByTestId("status-line")).toContainText("Scout selected");
  const hudBox = await page.getByTestId("hud").boundingBox();
  const boardBox = await page.getByTestId("board-frame").boundingBox();
  expect(hudBox?.width ?? 0).toBeGreaterThan(350);
  expect((hudBox?.y ?? 0) + (hudBox?.height ?? 0)).toBeGreaterThan(800);
  expect(boardBox?.width ?? 0).toBeGreaterThan(350);
  await page.screenshot({ path: path.join(artifacts, "mobile_solo_chart.png"), fullPage: false });
  await page.getByTestId("mode-fire").click();
  await expect(page.getByTestId("tile-2-8")).toHaveClass(/hl-fire/);
  await page.screenshot({ path: path.join(artifacts, "mobile_fire_highlights.png"), fullPage: false });
});

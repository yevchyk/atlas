import { expect, test } from "@playwright/test";

const screenshotDir = "e2e-screenshots";

test("Lab index lists modules", async ({ page }) => {
  await page.goto("/#/lab");
  await expect(page.getByRole("heading", { name: "Лабораторія Atlas" })).toBeVisible();
  await page.screenshot({ path: `${screenshotDir}/lab.png`, fullPage: true });
});

test("every ready Lab module renders without errors", async ({ page }) => {
  test.setTimeout(240_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));

  await page.goto("/#/lab");
  // The Lab comes as a piece of its own, after the page.
  await expect(page.locator("ul.modules a").first()).toBeVisible();
  const hrefs = await page
    .locator("ul.modules a")
    .evaluateAll((links) => links.map((link) => link.getAttribute("href") ?? ""));
  expect(hrefs.length).toBeGreaterThan(0);

  for (const href of hrefs) {
    const id = href.replace("#/lab/", "");
    await page.goto(`/${href}`);
    // A screen inside a module may have a title of its own.
    await expect(page.locator("h1").first()).toBeVisible();
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${screenshotDir}/lab-${id}.png`, fullPage: true });
  }

  expect(errors).toEqual([]);
});

test("credits page renders", async ({ page }) => {
  await page.goto("/#/credits");
  await expect(page.getByRole("heading", { name: "Автори" })).toBeVisible();
  await page.screenshot({ path: `${screenshotDir}/credits.png`, fullPage: true });
});

test("map module shows the OpenStreetMap attribution", async ({ page }) => {
  await page.goto("/#/lab/map");
  await expect(page.locator(".game-map")).toBeVisible();
  await expect(page.getByText("OpenStreetMap contributors").first()).toBeVisible();
});

test("battle screen plays the test battle replay to the end", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));

  await page.goto("/#/lab/battle-screen");
  await expect(page.locator(".battle-canvas canvas")).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: "×8" }).click();
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${screenshotDir}/battle-screen-playing.png`, fullPage: true });
  await expect(page.getByText("Повтор завершено")).toBeVisible({ timeout: 90_000 });
  await page.screenshot({ path: `${screenshotDir}/battle-screen-replay.png`, fullPage: true });
  expect(errors).toEqual([]);
});

test("battle screen lets the player move and finishes on auto-battle", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));

  await page.goto("/#/lab/battle-screen");
  await page.getByText("Грати самому").click();
  await page.getByRole("button", { name: "×8" }).click();
  const attack = page.getByRole("button", { name: /^⚔/ }).first();
  await expect(attack).toBeVisible({ timeout: 30_000 });
  await attack.click();
  await page.getByText("Автобій").click();
  await expect(page.getByText("Бій завершено")).toBeVisible({ timeout: 120_000 });
  await page.screenshot({ path: `${screenshotDir}/battle-screen-play.png`, fullPage: true });
  expect(errors).toEqual([]);
});

test("castle screen shows the treasury, buildings with a timer, recruiting and heroes", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));

  await page.goto("/#/lab/castle-screen");
  await expect(page.getByRole("heading", { name: "Замок" })).toBeVisible();
  await expect(page.getByText("642 золота")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Ратуша/ })).toBeVisible();
  await expect(page.getByText(/рівень 1, ще \d+ хв/).first()).toBeVisible();
  await expect(page.getByRole("button", { name: /^Курінь.*чекають/ })).toBeEnabled();
  await page.screenshot({ path: `${screenshotDir}/castle-screen.png`, fullPage: true });
  await page.getByRole("button", { name: "Забрати" }).first().click();
  await expect(page.getByText("(фікстура) Забрати дохід")).toBeVisible();
  expect(errors).toEqual([]);
});

test("the town in 3D opens a building and starts to build it", async ({ page }) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.emulateMedia({ reducedMotion: "reduce" });

  await page.goto("/#/lab/town");
  await expect(page.locator(".town:not(.loading)")).toBeVisible({ timeout: 60_000 });
  await page.getByRole("button", { name: /^Лазарет/ }).dispatchEvent("click");
  await expect(page.getByRole("heading", { name: "Лазарет" })).toBeVisible();
  await page.getByRole("button", { name: /^Покращити/ }).dispatchEvent("click");
  await expect(page.getByRole("button", { name: "Скасувати", exact: true })).toBeVisible();
  await page.screenshot({ path: `${screenshotDir}/town-works.png` });
  expect(errors).toEqual([]);
});

import { expect, test } from "@playwright/test";

const screenshotDir = "e2e-screenshots";

test("Lab index lists modules", async ({ page }) => {
  await page.goto("/#/lab");
  await expect(page.getByRole("heading", { name: "Лабораторія Atlas" })).toBeVisible();
  await page.screenshot({ path: `${screenshotDir}/lab.png`, fullPage: true });
});

test("every ready Lab module renders without errors", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));

  await page.goto("/#/lab");
  const hrefs = await page
    .locator("ul.modules a")
    .evaluateAll((links) => links.map((link) => link.getAttribute("href") ?? ""));
  expect(hrefs.length).toBeGreaterThan(0);

  for (const href of hrefs) {
    const id = href.replace("#/lab/", "");
    await page.goto(`/${href}`);
    await expect(page.locator("h1")).toBeVisible();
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

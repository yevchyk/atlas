import { expect, test } from "@playwright/test";

test.describe("with location allowed", () => {
  test.use({
    permissions: ["geolocation"],
    geolocation: { latitude: 49.1247, longitude: 24.7299, accuracy: 12 },
  });

  test("the real GPS moves the player", async ({ page, context }) => {
    await page.goto("/#/lab/geolocation");
    await page.getByRole("button", { name: "Увімкнути справжній GPS" }).click();
    await expect(page.getByText("49.12470, 24.72990 (gps)")).toBeVisible();
    await expect(page.getByText("active")).toBeVisible();

    await context.setGeolocation({ latitude: 49.126, longitude: 24.732, accuracy: 8 });
    await expect(page.getByText("49.12600, 24.73200 (gps)")).toBeVisible();
  });
});

test("without permission the player sees an explanation", async ({ page }) => {
  await page.goto("/#/lab/geolocation");
  await page.getByRole("button", { name: "Увімкнути справжній GPS" }).click();
  await expect(page.locator("code").filter({ hasText: "denied" })).toBeVisible();
});

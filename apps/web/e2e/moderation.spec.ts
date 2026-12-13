import { expect, test } from "@playwright/test";

test.describe("moderator screen on a phone", () => {
  test.use({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true });

  test("approves and rejects cards one by one, then reads feedback", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto("/#/lab/moderation");

    await expect(page.getByRole("heading", { name: "Козак-характерник" })).toBeVisible();
    await expect(page.getByText("⚠ Історична постать")).toBeVisible();
    await page.screenshot({ path: "e2e-screenshots/moderation-mobile.png", fullPage: true });

    await page.getByRole("button", { name: "Відхилити…" }).click();
    await page.getByRole("button", { name: "Арт чужий або знайдений в інтернеті." }).click();
    await page.getByRole("button", { name: "Відхилити", exact: true }).click();
    await expect(page.getByText("Відхилено: Козак-характерник")).toBeVisible();

    await expect(page.getByRole("heading", { name: "Іскровий голуб" })).toBeVisible();
    await page.getByRole("button", { name: "Схвалити" }).click();
    await expect(page.getByText("Черга порожня.")).toBeVisible();

    await page.getByRole("tab", { name: /Скарги/ }).click();
    await expect(page.getByText("Це арт з ArtStation")).toBeVisible();
    await page.getByRole("button", { name: "Зняти з гри" }).click();
    await expect(page.getByText("Знято з гри: Болотяний вогник")).toBeVisible();

    await page.getByRole("tab", { name: /Відгуки/ }).click();
    await expect(page.getByText("На карті не видно мого замку")).toBeVisible();

    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
    expect(errors).toEqual([]);
  });
});

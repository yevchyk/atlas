import { deflateSync } from "node:zlib";
import { expect, test } from "@playwright/test";

/** A small grey PNG made on the spot, standing in for a photo from the phone's gallery. */
function png(size: number): Buffer {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (data: Buffer) => {
    let c = 0xffffffff;
    for (const byte of data) c = (crcTable[(c ^ byte) & 0xff] as number) ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
    const out = Buffer.alloc(12 + data.length);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc(body), 8 + data.length);
    return out;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8;
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(size, 0x99)]);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(Buffer.concat(Array.from({ length: size }, () => row)))),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

test.describe("card creator on a phone", () => {
  test.use({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true });

  test("makes a card, sees the budget, adds art and submits it", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto("/#/lab/create-card");
    await page.getByRole("button", { name: "+ Нова картка" }).click();

    await page.getByLabel("Ім'я").fill("Дністровий рак");
    await page.getByLabel("Легенда").fill("Стереже броди Дністра від чужинців.");
    await page.getByRole("button", { name: "Вартові гаю" }).click();
    await page.getByRole("button", { name: "вода" }).click();
    await page.getByRole("button", { name: "танк" }).click();
    await page.getByRole("button", { name: "ближня" }).click();
    await page.getByRole("button", { name: /Стіна щитів/ }).click();

    for (let i = 0; i < 8; i++) await page.getByRole("button", { name: "HP більше" }).click();
    await expect(page.getByText(/Перевищено бюджет/)).toBeVisible();
    for (let i = 0; i < 8; i++) await page.getByRole("button", { name: "HP менше" }).click();
    await expect(page.getByText(/Перевищено бюджет/)).toHaveCount(0);

    await page
      .locator('input[type="file"]')
      .setInputFiles({ name: "photo.png", mimeType: "image/png", buffer: png(400) });
    await expect(page.locator(".card-preview img")).toBeVisible();
    await page.getByLabel("Погоджуюсь").check();
    await page.screenshot({ path: "e2e-screenshots/create-card-mobile.png", fullPage: true });

    await page.getByRole("button", { name: "Подати на модерацію" }).click();
    await expect(page.getByText("Картку подано!")).toBeVisible();
    await expect(page.getByText("чекає модератора")).toBeVisible();

    const width = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(width).toBeLessThanOrEqual(375);
    expect(errors).toEqual([]);
  });
});

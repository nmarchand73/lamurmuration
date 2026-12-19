import { expect, test } from '@playwright/test';

test('on suit une murmuration, on lance le faucon et on met en pause', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'La murmuration' })).toBeVisible();
  await expect(page.locator('canvas')).toBeVisible();
  await expect.poll(async () => page.evaluate(() => window.murmuration?.flock?.n ?? 0)).toBe(16000);
  await expect(page.getByRole('slider', { name: "Nombre d'oiseaux" })).toHaveValue('16000');

  await page.getByRole('button', { name: 'Proche' }).click();
  await expect(page.getByRole('button', { name: 'Proche' })).toHaveAttribute('aria-pressed', 'true');

  await page.getByRole('button', { name: 'Faucon' }).click();
  await expect.poll(async () => page.evaluate(() => window.murmuration.flock.falcon.active)).toBe(true);

  await page.getByRole('button', { name: 'Pause' }).click();
  await expect(page.getByRole('button', { name: 'Reprendre' })).toHaveAttribute('aria-pressed', 'true');

  await page.getByRole('button', { name: 'Mesures' }).click();
  await expect(page.locator('#hud')).toContainText('oiseaux', { timeout: 4000 });

  await page.getByRole('button', { name: 'Spectacle' }).click();
  await expect(page.getByRole('heading', { name: 'La murmuration' })).toBeHidden();
  await page.keyboard.press('KeyS');
  await expect(page.getByRole('heading', { name: 'La murmuration' })).toBeVisible();
});

import { expect, test } from '@playwright/test';

test('on suit une murmuration, on lance le faucon et on met en pause', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'La murmuration' })).toBeVisible();
  await expect(page.locator('canvas')).toBeVisible();
  await expect.poll(async () => page.evaluate(() => window.murmuration?.flock?.n ?? 0)).toBe(16000);
  // les réglages sont rangés dans un panneau
  const slider = page.getByRole('slider', { name: "Nombre d'oiseaux" });
  await expect(slider).toBeHidden();
  await page.getByRole('button', { name: 'Réglages' }).click();
  await expect(slider).toHaveValue('16000');
  await page.keyboard.press('Escape');
  await expect(slider).toBeHidden();

  await page.getByRole('button', { name: 'Proche' }).click();
  await expect(page.getByRole('button', { name: 'Proche' })).toHaveAttribute('aria-pressed', 'true');

  // le premier clic lance la musique, le bouton la coupe et la relance
  const music = () => page.evaluate(() => window.murmuration.music);
  await page.getByRole('button', { name: 'Sol', exact: true }).click();
  await expect.poll(async () => (await music()).time).toBeGreaterThan(0);
  await page.getByRole('button', { name: 'Musique' }).click();
  expect((await music()).playing).toBe(false);
  await page.getByRole('button', { name: 'Musique' }).click();
  await expect.poll(async () => (await music()).playing).toBe(true);

  await page.getByRole('button', { name: 'Faucon', exact: true }).click();
  // cris décodés, et un sifflement quand le faucon pique
  const effects = () => page.evaluate(() => window.murmuration.effects);
  await expect.poll(async () => (await effects()).calls).toBe(true);
  await expect.poll(async () => (await effects()).whistle, { intervals: [100] }).toBeGreaterThan(0.2);
  await expect.poll(async () => page.evaluate(() => window.murmuration.flock.falcon.active)).toBe(true);
  await expect.poll(async () => page.evaluate(() => {
    const c = window.murmuration.camera, f = window.murmuration.flock.falcon.pos;
    return Math.hypot(c.x - f[0], c.y - f[1], c.z - f[2]);
  })).toBeLessThan(30);
  // le faucon doit être au milieu de l'image, pas seulement proche
  await expect.poll(async () => page.evaluate(() => {
    const t = window.murmuration.target, f = window.murmuration.flock.falcon.pos;
    return Math.hypot(t.x - f[0], t.y - f[1], t.z - f[2]);
  })).toBeLessThan(3);

  await page.getByRole('button', { name: 'Lâcher le faucon' }).click();
  await expect.poll(async () => page.evaluate(() => window.murmuration.flock.falcon.active)).toBe(true);

  await page.getByRole('button', { name: 'Pause' }).click();
  await expect(page.getByRole('button', { name: 'Reprendre' })).toHaveAttribute('aria-pressed', 'true');

  await page.getByRole('button', { name: 'Réglages' }).click();
  await page.getByRole('button', { name: 'Mesures' }).click();
  await expect(page.locator('#hud')).toContainText('oiseaux', { timeout: 4000 });

  await page.getByRole('button', { name: 'Spectacle' }).click();
  await expect(page.getByRole('heading', { name: 'La murmuration' })).toBeHidden();
  await page.keyboard.press('KeyS');
  await expect(page.getByRole('heading', { name: 'La murmuration' })).toBeVisible();

  // dans la peau d'un oiseau ; un second clic en change, V en sort
  const rider = () => page.evaluate(() => window.murmuration.rider);
  await page.getByRole('button', { name: 'Oiseau' }).click();
  const resumeRide = page.getByRole('button', { name: 'Reprendre' });
  if (await resumeRide.count()) await resumeRide.click();
  await expect.poll(async () => (await rider())?.distance ?? 99).toBeLessThan(1.5);
  const first = (await rider()).bird;
  await page.getByRole('button', { name: 'Oiseau' }).click();
  await expect.poll(async () => (await rider()).bird).not.toBe(first);
  await page.keyboard.press('v');
  expect(await rider()).toBeNull();

  // le faucon reste disponible au coucher ; « Nouvelle soirée » rend le vol entier
  await page.getByRole('button', { name: 'Coucher' }).click();
  const resume = page.getByRole('button', { name: 'Reprendre' });
  if (await resume.count()) await resume.click();
  await expect(page.getByRole('button', { name: 'Lâcher le faucon' })).toBeEnabled();
  await expect.poll(async () => (await page.evaluate(() => window.murmuration.roost)).landed, { timeout: 30000 }).toBeGreaterThan(0);
  await page.getByRole('button', { name: 'Nouvelle soirée' }).click();
  await expect(page.getByRole('button', { name: 'Lâcher le faucon' })).toBeEnabled();
  await expect.poll(async () => (await page.evaluate(() => window.murmuration.roost)).on).toBe(false);
});

test('la journée en boucle cache les boutons et se quitte à la souris', async ({ page }) => {
  await page.goto('/');
  await expect.poll(async () => page.evaluate(() => window.murmuration?.flock?.n ?? 0)).toBe(16000);
  const title = page.getByRole('heading', { name: 'La murmuration' });
  await page.getByRole('button', { name: 'En boucle' }).click();
  await expect(title).toBeHidden();
  await expect(page.locator('#subtitle')).toContainText('aube');
  await page.mouse.move(300, 300);
  await page.mouse.move(420, 360);
  await page.getByRole('button', { name: 'Quitter la boucle' }).click();
  await expect(title).toBeVisible();
  // Spectacle se quitte de la même façon
  await page.getByRole('button', { name: 'Spectacle' }).click();
  await expect(title).toBeHidden();
  await page.mouse.move(500, 300);
  await page.getByRole('button', { name: 'Afficher les boutons' }).click();
  await expect(title).toBeVisible();
});

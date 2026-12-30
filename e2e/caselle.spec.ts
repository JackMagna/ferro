import { test, expect, nav, openPlan } from './fixtures';
import type { Page } from '@playwright/test';

/** Tema Caselle (quello predefinito): riquadro in alto, striscia del carico, recupero, pannello della giornata. */
const caption = (page: Page) => page.locator('.cell-panel [role="status"]');
const load = (page: Page) => page.getByRole('slider');
const openGuest = async (page: Page) => {
  await page.goto('./');
  await page.getByRole('button', { name: 'Usa senza account' }).click();
  await expect(caption(page)).toHaveText('Carico in kg, serie 1');
};
const kg = async (page: Page) => Number(await load(page).getAttribute('aria-valuenow'));

test('striscia del carico: tasti, trascinamento, limite e numero scritto', async ({ page, pageErrors }) => {
  await openGuest(page);
  await load(page).scrollIntoViewIfNeeded();
  await page.getByRole('button', { name: 'Scrivi' }).first().click();
  await page.keyboard.type('41,3');
  await page.keyboard.press('Enter');
  await expect.poll(() => kg(page)).toBe(41.3);

  await page.getByRole('button', { name: 'Aggiungi 2,5 kg' }).click();
  await expect.poll(() => kg(page)).toBe(43.8);

  // trascinare di due caselle verso sinistra = due passi in più
  await page.evaluate(() => window.scrollTo(0, 260));
  await page.waitForTimeout(700);
  const box = (await load(page).boundingBox())!;
  const y = box.y + box.height / 2;
  await page.mouse.move(box.x + 250, y);
  await page.mouse.down();
  for (let i = 1; i <= 19; i++) await page.mouse.move(box.x + 250 - i * 8, y);
  await page.waitForTimeout(150);
  await page.mouse.up();
  await expect.poll(() => kg(page)).toBe(48.8);

  // il carico scelto è quello registrato
  await page.getByRole('button', { name: 'Completa serie 1' }).click();
  await expect(page.getByRole('tab').first()).toContainText('48,8×');

  // non si scende sotto lo zero
  await page.getByRole('button', { name: 'Scrivi' }).first().click();
  await page.keyboard.type('2');
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Togli 2,5 kg' }).click();
  await expect.poll(() => kg(page)).toBe(2);
  expect(pageErrors).toEqual([]);
});

test('recupero nel riquadro, che si restringe scorrendo e non disturba le altre sezioni', async ({ page }) => {
  await openGuest(page);
  await page.getByRole('button', { name: 'Completa serie 1' }).click();
  await expect(caption(page)).toHaveText('Recupero');
  await page.getByRole('button', { name: 'Aggiungi 30 secondi' }).click();
  await page.getByRole('button', { name: 'Chiudi timer' }).click();
  await expect(caption(page)).toHaveText('Carico in kg, serie 2');

  const mini = page.locator('.cell-panel [aria-hidden="true"]', { hasText: 'Serie 2' });
  await expect(mini).toHaveCSS('opacity', '0');
  await page.evaluate(() => window.scrollTo(0, 400));
  await expect(mini).toHaveCSS('opacity', '1');

  // nelle altre sezioni la testata torna quella di sempre e lo scorrimento resta fermo dov'è
  await nav(page, 'Pasti');
  await expect(page.getByRole('button', { name: 'Concludi' })).toHaveCount(0);
  await page.evaluate(() => window.scrollTo(0, 80));
  await page.waitForTimeout(600);
  expect(await page.evaluate(() => Math.round(window.scrollY))).toBe(80);
  await nav(page, 'Allenamento');
  await expect(page.getByRole('button', { name: 'Concludi' })).toBeVisible();
});

test('dal pannello si passa a un altro esercizio; finite le serie si va al prossimo', async ({ page }) => {
  await openGuest(page);
  const plan = await openPlan(page);
  const exercises = plan.getByRole('navigation', { name: 'Esercizi della giornata' }).getByRole('button');
  await exercises.nth(1).click();
  await expect(plan).toHaveCount(0);
  const second = await page.locator('#exercise-title').textContent();
  const sets = await page.getByRole('tab').count();
  for (let i = 1; i <= sets; i++) await page.getByRole('button', { name: `Completa serie ${i}` }).click();
  // finite le serie si passa da soli al prossimo; tornando indietro, il pulsante grande riporta avanti
  await expect(page.locator('#exercise-title')).not.toHaveText(second!);
  await page.getByRole('button', { name: 'Precedente' }).click();
  await expect(page.locator('#exercise-title')).toHaveText(second!);
  await page.getByRole('button', { name: 'Prossimo esercizio' }).click();
  await expect(page.locator('#exercise-title')).not.toHaveText(second!);
});

test('chi preferisce un altro tema ritrova la schermata di prima', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('irontrack:theme', JSON.stringify({ theme: 'classico', mode: 'dark' })));
  await page.goto('./');
  await page.getByRole('button', { name: 'Usa senza account' }).click();
  await expect(page.getByRole('radiogroup', { name: 'Giorno' })).toBeVisible();
  await expect(page.locator('.cell-panel')).toHaveCount(0);
  await page.getByRole('button', { name: 'Completa serie 1' }).click();
  await expect(page.getByRole('timer')).toContainText('Recupero');
});

test('dito fermo sul +, tastiera chiusa con Indietro, titolo in vista cambiando esercizio', async ({ page }) => {
  await openGuest(page);
  const start = await kg(page);
  const plus = page.getByRole('button', { name: 'Aggiungi 2,5 kg' });
  await plus.scrollIntoViewIfNeeded();
  await page.evaluate(() => window.scrollTo(0, 260));
  await page.waitForTimeout(700);
  const box = (await plus.boundingBox())!;
  await page.mouse.move(box.x + 20, box.y + 20);
  await page.mouse.down();
  await expect.poll(() => kg(page)).toBeGreaterThanOrEqual(start + 7.5);
  await page.mouse.up();

  // la tastiera restringe la pagina; quando sparisce il numero scritto vale subito
  const size = page.viewportSize()!;
  await page.getByRole('button', { name: 'Scrivi' }).first().click();
  await page.keyboard.type('57,5');
  await page.setViewportSize({ ...size, height: size.height - 300 });
  await page.waitForTimeout(200);
  await page.setViewportSize(size);
  await expect.poll(() => kg(page)).toBe(57.5);

  await page.evaluate(() => window.scrollTo(0, 500));
  await page.waitForTimeout(700);
  await page.getByRole('button', { name: 'Successivo' }).click();
  await page.waitForTimeout(700);
  const title = (await page.locator('#exercise-title').boundingBox())!;
  const dock = await page.locator('.app-header').evaluate((el) => el.getBoundingClientRect().bottom);
  expect(title.y).toBeGreaterThanOrEqual(dock + 64);
});

test('mentre si scrivono le ripetizioni il campo resta in vista', async ({ page }) => {
  await openGuest(page);
  const reps = page.locator('.stepper input').first();
  // come sul telefono: la tastiera restringe la pagina con il campo appena sopra il bordo
  await page.evaluate(() => window.scrollTo(0, 200));
  await page.waitForTimeout(700);
  const size = page.viewportSize()!;
  await page.setViewportSize({ ...size, height: size.height - 300 });
  await page.locator('.stepper').first().getByRole('button', { name: 'Scrivi' }).click();
  await page.waitForTimeout(600);
  const box = (await reps.boundingBox())!;
  const dock = (await page.locator('.cell-dock').boundingBox())!;
  expect(box.y + box.height).toBeLessThanOrEqual(dock.y + 12);
  await page.setViewportSize(size);
});

test('durante il recupero la striscia del carico resta sopra «Completa serie»', async ({ page }) => {
  // 777: lo spazio utile dello Xiaomi Mi Note 10, dove a 800 andava bene e lì no
  await page.setViewportSize({ width: 392, height: 777 });
  await openGuest(page);
  const room = async () => {
    await page.waitForTimeout(800);
    const strip = (await load(page).boundingBox())!;
    const go = (await page.locator('.cell-go').boundingBox())!;
    return go.y - strip.y - strip.height;
  };
  await page.getByRole('button', { name: 'Completa serie 1' }).click();
  await expect(caption(page)).toHaveText('Recupero');
  expect(await room()).toBeGreaterThanOrEqual(0);
  // passati all'esercizio dopo, il pulsante per sostituirlo non deve rubare altezza
  await page.getByRole('button', { name: 'Completa serie 2' }).click();
  await page.getByRole('button', { name: 'Completa serie 3' }).click();
  await expect(page.getByRole('button', { name: 'Completa serie 1' })).toBeVisible();
  expect(await room()).toBeGreaterThanOrEqual(0);
});

test('cuore per la fascia sempre in vista, passi del carico tutti interi, ripetizioni al centro', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await openGuest(page);
  const steps = page.getByRole('radiogroup', { name: /Passo del carico/ });
  await expect(steps.getByRole('radio')).toHaveCount(6);
  expect(await steps.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
  const off = await page.locator('.stepper').first().evaluate((el) => {
    const card = el.getBoundingClientRect();
    const number = el.querySelector('input')!.getBoundingClientRect();
    return Math.abs(number.left + number.right - card.left - card.right) / 2;
  });
  expect(off).toBeLessThanOrEqual(1);
  await page.getByRole('button', { name: 'Collega sensore cardio' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
});

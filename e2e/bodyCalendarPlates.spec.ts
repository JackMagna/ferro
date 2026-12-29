import { test, expect } from './fixtures';
import type { Page } from '@playwright/test';

/** Figura da toccare, calendario degli allenamenti, dischi per lato e riscaldamento. Senza account. */
const program = {
  title: 'Scheda', athlete: '', trainer: '', totalWeeks: 1,
  guidelines: { modalitaEsecuzione: [], progressione: '', cedimento: '' },
  days: [
    { id: 'a', title: 'Giorno A', exercises: [
      { id: 'a1', name: 'Panca piana bilanciere', libraryId: 'Barbell_Bench_Press_-_Medium_Grip', warmupNote: '2 serie di avvicinamento', sectionType: 'progressione', restTimeSec: 120, weeks: { 1: '3X8' } },
      { id: 'a2', name: 'Leg press', libraryId: 'Leg_Press', sectionType: 'progressione', restTimeSec: 120, weeks: { 1: '3X10' } }
    ] },
    { id: 'b', title: 'Giorno B', exercises: [{ id: 'b1', name: 'Chest press', libraryId: 'Leverage_Chest_Press', sectionType: 'progressione', restTimeSec: 0, weeks: { 1: '3X8' } }] }
  ]
};

async function seed(page: Page) {
  await page.addInitScript((p) => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    const sessions = [2, 5, 9, 12, 16, 19].map((ago) => {
      const at = Date.now() - ago * 86_400_000;
      return { id: `s${ago}`, date: new Date(at).toLocaleDateString('sv'), startedAt: at, endedAt: at + 3_600_000, dayId: 'b', dayTitle: 'Giorno B', weekNumber: 1, durationMinutes: 60, totalVolumeKg: 1980,
        sets: [0, 1, 2].map((setIndex) => ({ exerciseId: 'a1', exerciseName: 'Panca piana bilanciere', setIndex, weightKg: 82.5, reps: 7 })) };
    });
    localStorage.setItem('irontrack:guest', 'true');
    localStorage.setItem('irontrack:local-data', JSON.stringify({ program: p, sessions, measurements: [], meals: [], dietPlan: null, spreadsheetId: '', savedMeals: [], water: {} }));
  }, program);
  await page.goto('./');
}
/** Tocca al centro di un punto della figura (coordinate del disegno, 100 × 200). */
async function tapBody(page: Page, side: 0 | 1, x: number, y: number) {
  const box = (await page.locator('svg.rbh').nth(side).boundingBox())!;
  await page.mouse.click(box.x + (box.width * x) / 100, box.y + (box.height * y) / 200);
}
const section = (page: Page, name: string) => page.getByRole('navigation', { name: 'Sezioni' }).getByRole('button', { name });

test('dischi per lato e riscaldamento seguono il carico e il bilanciere scelto', async ({ page, pageErrors }) => {
  await seed(page);
  await expect(page.getByRole('heading', { name: 'Panca piana bilanciere' })).toBeVisible();
  await page.getByRole('button', { name: /Per lato: 20 \+ 10 \+ 1,25/ }).click();
  const sheet = page.getByRole('dialog', { name: 'Dischi e riscaldamento' });
  await expect(sheet).toContainText('La scheda dice: 2 serie di avvicinamento.');
  await expect(sheet.getByRole('listitem')).toHaveCount(4);
  await sheet.getByRole('radio', { name: '15 kg' }).click();
  await expect(sheet).toContainText('Per lato: 20 + 10 + 2,5 + 1,25');
  await sheet.getByRole('button', { name: '1,25', exact: true }).click();
  await expect(sheet).toContainText('non si può comporre');
  await page.keyboard.press('Escape');
  // il carico della serie non è cambiato, e la scelta resta dopo aver riaperto l'app
  await expect(page.getByRole('tab', { name: /Serie 1/ })).toContainText('82,5 kg');
  await page.reload();
  await expect(page.getByText('Bilanciere 15 kg, riscaldamento').or(page.getByText(/Con i tuoi dischi arrivi a 80 kg/))).toBeVisible();
  expect(pageErrors).toEqual([]);
});

test('sostituzione: si parte dallo stesso muscolo e la figura lo cambia', async ({ page, pageErrors }) => {
  await seed(page);
  await page.getByRole('button', { name: /Sostituisci Panca piana bilanciere/ }).click();
  const sheet = page.getByRole('dialog', { name: 'Sostituisci esercizio' });
  await expect(sheet.getByRole('button', { name: /Chest press/ }).first()).toBeVisible();
  await expect(sheet.getByRole('button', { name: /Leg extension/ })).toHaveCount(0);
  await sheet.getByRole('button', { name: 'Petto', exact: true }).click();
  await tapBody(page, 0, 38, 120);
  await expect(sheet.getByRole('button', { name: 'Quadricipiti', exact: true })).toBeVisible();
  await sheet.getByRole('button', { name: /Leg extension/ }).click();
  await expect(page.getByRole('heading', { name: 'Leg extension' })).toBeVisible();
  expect(pageErrors).toEqual([]);
});

test('libreria: un tocco filtra, il secondo toglie il filtro', async ({ page }) => {
  await seed(page);
  await section(page, 'Esercizi').click();
  await page.getByRole('button', { name: 'Scegli il muscolo sulla figura' }).click();
  await tapBody(page, 0, 40, 48);
  await expect(page.getByRole('main').getByRole('combobox').first()).toHaveValue('chest');
  await page.getByRole('button', { name: 'Petto', exact: true }).click();
  await tapBody(page, 0, 40, 48);
  await expect(page.getByRole('main').getByRole('combobox').first()).toHaveValue('');
});

test('calendario: il giorno toccato apre la seduta nello storico', async ({ page, pageErrors }) => {
  await seed(page);
  await section(page, 'Progressi').click();
  const calendar = page.getByRole('region', { name: 'Calendario degli allenamenti' });
  await expect(calendar).toBeVisible();
  // nei primi giorni del mese le sedute stanno nel mese prima
  if (!(await calendar.getByRole('button', { name: /: Giorno B/ }).count())) await calendar.getByRole('button', { name: 'Mese precedente' }).click();
  await calendar.getByRole('button', { name: /: Giorno B/ }).last().click();
  await expect(page.getByRole('main').locator('[aria-expanded="true"]')).toHaveCount(1);
  await expect(page.locator('[id^="seduta-"]').getByText(/82,5×7/)).toBeVisible();
  expect(pageErrors).toEqual([]);
});

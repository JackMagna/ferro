import { test, expect } from './fixtures';
import type { Page } from '@playwright/test';

/** Proposta del carico: si applica solo con «Usa», si annulla e sparisce quando si inizia l'esercizio. Senza account. */
const program = {
  title: 'Scheda', athlete: '', trainer: '', totalWeeks: 2,
  guidelines: { modalitaEsecuzione: [], progressione: '', cedimento: '' },
  days: [{ id: 'a', title: 'Giorno A', exercises: [
    { id: 'a1', name: 'Leg press', sectionType: 'progressione', restTimeSec: 0, weeks: { 1: '2X10', 2: '2X10' } },
    { id: 'a2', name: 'Chest press', sectionType: 'progressione', restTimeSec: 0, weeks: { 1: '2X10', 2: '2X10 40 kg' } }
  ] }]
};

/** Scheda e una seduta della settimana scorsa: Leg press 100 kg, Chest press 35 kg, tutte le ripetizioni fatte */
async function seed(page: Page, plan: typeof program) {
  await page.addInitScript((p) => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    const at = Date.now() - 7 * 86_400_000;
    const sets = [['a1', 'Leg press', 100], ['a2', 'Chest press', 35]].flatMap(([exerciseId, exerciseName, weightKg]) =>
      [0, 1].map((setIndex) => ({ exerciseId, exerciseName, setIndex, weightKg, reps: 10 })));
    const session = { id: 'old', date: new Date(at).toISOString().slice(0, 10), startedAt: at, endedAt: at + 3_600_000, dayId: 'a', dayTitle: 'Giorno A', weekNumber: 1, durationMinutes: 60, totalVolumeKg: 0, sets };
    localStorage.setItem('irontrack:guest', 'true');
    localStorage.setItem('irontrack:local-data', JSON.stringify({ program: p, sessions: [session], measurements: [], meals: [], dietPlan: null, spreadsheetId: '', savedMeals: [], water: {} }));
  }, plan);
}

test('proposta del carico: «Usa», «Annulla» e carico del coach intatto', async ({ page, pageErrors }) => {
  await seed(page, program);
  await page.goto('./');

  await expect(page.getByRole('heading', { name: 'Leg press' })).toBeVisible();
  const card = page.getByRole('status').filter({ hasText: /102,5/ });
  await expect(card).toContainText('Oggi prova 102,5');
  // finché non si tocca «Usa» il carico è quello dell'ultima volta
  await expect(page.getByRole('tab', { name: /Serie 1/ })).toContainText('100 kg');
  await card.getByRole('button', { name: 'Usa' }).click();
  await expect(page.getByRole('tab', { name: /Serie 2/ })).toContainText('102,5 kg');
  await card.getByRole('button', { name: 'Annulla' }).click();
  await expect(page.getByRole('tab', { name: /Serie 2/ })).toContainText('100 kg');
  await card.getByRole('button', { name: 'Usa' }).click();

  await page.getByRole('button', { name: 'Completa serie 1' }).click();
  await expect(card.getByRole('button')).toHaveCount(0);
  await page.getByRole('button', { name: 'Completa serie 2' }).click();
  await expect(page.getByRole('heading', { name: 'Chest press' })).toBeVisible();
  await expect(page.getByRole('tab', { name: /Serie 1/ })).toContainText('40 kg');
  await expect(page.getByText(/Oggi prova/)).toHaveCount(0);
  expect(pageErrors).toEqual([]);
});

test('nel tema Caselle la proposta aspetta la fine del recupero', async ({ page }) => {
  await page.setViewportSize({ width: 393, height: 800 });
  const [first, second] = program.days[0].exercises;
  // senza il carico del coach anche il secondo esercizio riceve una proposta
  await seed(page, { ...program, days: [{ ...program.days[0], exercises: [{ ...first, restTimeSec: 90 }, { ...second, weeks: { 1: '2X10', 2: '2X10' } }] }] });
  await page.goto('./');
  await expect(page.getByText('Oggi prova 102,5')).toBeVisible();
  await page.getByRole('button', { name: 'Completa serie 1' }).click();
  await page.getByRole('button', { name: 'Completa serie 2' }).click();
  await expect(page.getByRole('heading', { name: 'Chest press' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Chiudi timer' })).toBeVisible();
  await expect(page.getByText(/Oggi prova/)).toHaveCount(0);
  await page.getByRole('button', { name: 'Chiudi timer' }).click();
  await expect(page.getByText(/Oggi prova/)).toBeVisible();
});

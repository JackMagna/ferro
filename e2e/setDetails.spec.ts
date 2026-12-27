import { test, expect, nav } from './fixtures';

/** Serie per lato, dropset, sostituzione al volo e nota della volta scorsa, senza account. */
const program = {
  title: 'Scheda', athlete: '', trainer: '', totalWeeks: 1,
  guidelines: { modalitaEsecuzione: [], progressione: '', cedimento: '' },
  days: [
    { id: 'a', title: 'Giorno A', exercises: [
      { id: 'a1', name: 'Affondi con manubri', sectionType: 'progressione', restTimeSec: 0, weeks: { 1: '2X10' } },
      { id: 'a2', name: 'Leg press', sectionType: 'cedimento', restTimeSec: 0, weeks: { 1: '2X10' } }
    ] },
    { id: 'b', title: 'Giorno B', exercises: [{ id: 'b1', name: 'Hack squat', sectionType: 'progressione', restTimeSec: 0, weeks: { 1: '3X8' } }] }
  ]
};
const previous = {
  id: 'old', date: '2026-11-30', startedAt: Date.parse('2026-11-30T18:00:00'), endedAt: Date.parse('2026-11-30T19:00:00'),
  dayId: 'b', dayTitle: 'Giorno B', weekNumber: 1, durationMinutes: 60, totalVolumeKg: 0,
  sets: [{ exerciseId: 'a1', exerciseName: 'Affondi con manubri', setIndex: 0, weightKg: 12, reps: 10 }],
  notes: [{ exerciseId: 'a1', exerciseName: 'Affondi con manubri', text: 'Passo lungo' }]
};

test('per lato, dropset, sostituzione e nota si registrano e si salvano', async ({ page, pageErrors }) => {
  await page.addInitScript(([p, s]) => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem('irontrack:guest', 'true');
    localStorage.setItem('irontrack:local-data', JSON.stringify({ program: p, sessions: [s], measurements: [], meals: [], dietPlan: null, spreadsheetId: '', savedMeals: [], water: {} }));
  }, [program, previous] as const);
  await page.goto('./');

  await expect(page.getByRole('heading', { name: 'Affondi con manubri' })).toBeVisible();
  await expect(page.getByText('Passo lungo')).toBeVisible();
  await page.getByRole('button', { name: /Usa anche oggi/ }).click();
  await expect(page.getByLabel('Nota di oggi su Affondi con manubri')).toHaveValue('Passo lungo');

  await page.getByRole('switch', { name: /Per lato/ }).click();
  await expect(page.getByRole('tab', { name: /Serie 2 · Dx/ })).toBeVisible();
  await page.getByRole('button', { name: 'Completa serie 1 · Sx' }).click();
  await page.getByRole('button', { name: 'Completa serie 1 · Dx' }).click();
  await page.getByRole('button', { name: '+ Scalata (dropset)' }).click();
  await page.getByRole('button', { name: 'Completa serie 2 · Sx' }).click();
  await page.getByRole('button', { name: 'Completa serie 2 · Dx' }).click();

  await expect(page.getByRole('heading', { name: 'Leg press' })).toBeVisible();
  await page.getByRole('button', { name: 'Sostituisci Leg press con un altro esercizio' }).click();
  await page.getByRole('button', { name: /Hack squat/ }).click();
  await expect(page.getByRole('heading', { name: 'Hack squat' })).toBeVisible();
  await expect(page.getByRole('main').getByText('Al posto di')).toBeVisible();
  await page.getByRole('button', { name: 'Completa serie 1' }).click();

  await page.getByRole('button', { name: 'Concludi' }).click();
  await page.getByRole('button', { name: 'Salva allenamento' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Allenamento salvato: 3 serie' }).last()).toBeVisible();

  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('irontrack:local-data') ?? '{}').sessions.find((s: { id: string }) => s.id !== 'old'));
  expect(saved.sets.filter((s: { exerciseId: string }) => s.exerciseId === 'a1').map((s: { side: string; setIndex: number }) => `${s.setIndex}${s.side}`)).toEqual(['0sx', '0dx', '1sx', '1dx']);
  expect(saved.sets[2].drops).toEqual([{ weightKg: 10, reps: 10 }]);
  expect(saved.sets[4]).toMatchObject({ exerciseId: 'b1', exerciseName: 'Hack squat', replaces: 'a2' });
  expect(saved.notes).toEqual([{ exerciseId: 'a1', exerciseName: 'Affondi con manubri', text: 'Passo lungo' }]);

  await nav(page, 'Progressi');
  await page.getByRole('button', { name: /Giorno A/ }).first().click();
  await expect(page.getByText('Nota: Passo lungo')).toBeVisible();
  expect(pageErrors).toEqual([]);
});

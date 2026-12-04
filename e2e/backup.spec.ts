import { readFile } from 'node:fs/promises';
import { test, expect, expectToast } from './fixtures';

const DAY = 86_400_000;

function seed() {
  const now = Date.now();
  // il primo allenamento è di 12 giorni fa: il promemoria settimanale è già scaduto
  const sessions = [3, 12].map((ago, i) => ({
    id: `s${i}`, date: new Date(now - ago * DAY).toISOString().slice(0, 10), startedAt: now - ago * DAY, endedAt: now - ago * DAY + 3_600_000,
    dayId: 'g1', dayTitle: 'Giorno 1', weekNumber: 1, durationMinutes: 60, totalVolumeKg: 4000, sets: []
  }));
  return {
    program: {
      title: 'Scheda', athlete: '', trainer: '', totalWeeks: 1, guidelines: { modalitaEsecuzione: [], progressione: '', cedimento: '' },
      days: [{ id: 'g1', title: 'Giorno 1', exercises: [{ id: 'pa', name: 'Panca piana', sectionType: 'progressione', restTimeSec: 0, weeks: { 1: '3x10' } }] }]
    },
    sessions, measurements: [], meals: [], dietPlan: null, spreadsheetId: '', savedMeals: [], water: {}
  };
}

test('senza account: copia automatica, promemoria, «Salva» e ripristino dopo la perdita dei dati', async ({ page, pageErrors }) => {
  await page.addInitScript((d) => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem('irontrack:guest', 'true');
    localStorage.setItem('irontrack:tour', JSON.stringify({ v: 99, status: 'done' }));
    localStorage.setItem('irontrack:local-data', JSON.stringify(d));
  }, seed());
  await page.goto('./');
  await expect(page.getByRole('heading', { name: 'Panca piana' })).toBeVisible();

  // promemoria: nessuna copia salvata fuori e primo allenamento di 12 giorni fa
  const banner = page.getByTestId('backup-banner');
  await expect(banner).toContainText('Salva una copia dei tuoi dati');
  const download = page.waitForEvent('download');
  await banner.getByRole('button', { name: 'Salva' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^ferro-backup-\d{4}-\d{2}-\d{2}\.json$/);
  const saved = JSON.parse(await readFile(await file.path(), 'utf8'));
  expect(saved).toMatchObject({ app: 'irontrack', version: 2 });
  expect(saved.sessions).toHaveLength(2);
  await expect(banner).toHaveCount(0);

  // la copia automatica del giorno compare in Account e dati
  await page.getByRole('button', { name: 'Account e impostazioni' }).click();
  await expect(page.getByTestId('backup-snapshots')).toContainText('2 allenamenti · 0 misure · 0 pasti');
  await page.keyboard.press('Escape');

  // i dati dell'app spariscono (browser che svuota lo spazio, errore…): Ferro propone l'ultima copia
  await page.evaluate(() => localStorage.removeItem('irontrack:local-data'));
  await page.reload();
  await expect(banner).toContainText('Ritrova i tuoi dati');
  await expect(banner).toContainText('2 allenamenti');
  await banner.getByRole('button', { name: 'Ripristina' }).click();
  await expectToast(page, 'Copia ripristinata');
  await expect(banner).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Panca piana' })).toBeVisible();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('irontrack:local-data') ?? '{}').sessions?.length)).toBe(2);
  expect(pageErrors).toEqual([]);
});

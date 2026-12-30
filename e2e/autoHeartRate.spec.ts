import { test, expect, nav, openAccount } from './fixtures';

const MIN = 60_000;
const NOW = Date.parse('2026-12-27T18:00:00Z');
const start = NOW - 65 * MIN;
const end = NOW - 5 * MIN;
const program = {
  title: 'Scheda', athlete: '', trainer: '', totalWeeks: 1,
  guidelines: { modalitaEsecuzione: [], progressione: '', cedimento: '' },
  days: [{ id: 'g1', title: 'Petto', exercises: [{ id: 'pp', name: 'Panca piana', sectionType: 'progressione', restTimeSec: 90, weeks: { 1: '3x8' } }] }]
};
const session = {
  id: 's1', date: '2026-12-27', startedAt: start, endedAt: end, dayId: 'g1', dayTitle: 'Petto', weekNumber: 1,
  durationMinutes: 60, totalVolumeKg: 480, healthSynced: true,
  sets: [{ exerciseId: 'pp', exerciseName: 'Panca piana', setIndex: 0, weightKg: 60, reps: 8 }]
};

test('battito: arriva da solo quando l\'orologio ha sincronizzato tutto l\'allenamento', async ({ page, pageErrors }) => {
  // Google Health finto: un battito al minuto, fino a dove l'orologio ha sincronizzato
  let syncedUntil = start + 20 * MIN;
  let reads = 0;
  await page.route('https://health.googleapis.com/**', (route) => {
    reads++;
    const dataPoints = [];
    for (let at = start, i = 0; at < syncedUntil; at += MIN, i++) {
      dataPoints.push({ heartRate: { sampleTime: { physicalTime: new Date(at).toISOString() }, beatsPerMinute: i < 30 ? '100' : '140' } });
    }
    return route.fulfill({ json: { dataPoints } });
  });
  await page.clock.install({ time: NOW });
  await page.addInitScript(({ p, s, exp }) => {
    if (localStorage.getItem('irontrack:guest')) return; // dopo un ricaricamento restano i dati veri
    localStorage.setItem('irontrack:guest', 'true');
    localStorage.setItem('irontrack:consent', JSON.stringify({ version: 1, at: '2026-12-01T10:00:00Z' }));
    localStorage.setItem('irontrack:health-source', JSON.stringify('googlehealth'));
    localStorage.setItem('irontrack:gh-connected', 'true');
    localStorage.setItem('irontrack:google-token:health', JSON.stringify({ token: 'finto', expiresAt: exp }));
    localStorage.setItem('irontrack:local-data', JSON.stringify({ program: p, sessions: [s], measurements: [], meals: [], dietPlan: null, spreadsheetId: '', savedMeals: [], water: {} }));
  }, { p: program, s: session, exp: NOW + 600 * MIN });
  await page.goto('./');

  // solo i primi 20 minuti: non si salva una media parziale
  await expect.poll(() => reads).toBeGreaterThan(0);
  await nav(page, 'Progressi');
  const row = page.getByRole('button', { name: /· Petto/ });
  await expect(row).toBeVisible();
  await expect(row).not.toContainText('bpm');

  // dopo la sincronizzazione arriva senza toccare niente
  syncedUntil = end;
  await page.clock.runFor(6 * MIN);
  await expect(row).toContainText('120 bpm medi');

  // arrivato una volta, non si chiede più
  const after = reads;
  await page.clock.runFor(12 * MIN);
  expect(reads).toBe(after);

  const account = await openAccount(page);
  await expect(account.getByRole('checkbox', { name: /Importa il battito dopo ogni allenamento/ })).toBeChecked();
  expect(pageErrors).toEqual([]);
});

test('battito: con l\'opzione spenta non si legge niente', async ({ page }) => {
  let reads = 0;
  await page.route('https://health.googleapis.com/**', (route) => { reads++; return route.fulfill({ json: {} }); });
  await page.clock.install({ time: NOW });
  await page.addInitScript(({ p, s, exp }) => {
    localStorage.setItem('irontrack:guest', 'true');
    localStorage.setItem('irontrack:consent', JSON.stringify({ version: 1, at: '2026-12-01T10:00:00Z' }));
    localStorage.setItem('irontrack:health-source', JSON.stringify('googlehealth'));
    localStorage.setItem('irontrack:gh-connected', 'true');
    localStorage.setItem('irontrack:health-prefs', JSON.stringify({ autoHr: false }));
    localStorage.setItem('irontrack:google-token:health', JSON.stringify({ token: 'finto', expiresAt: exp }));
    localStorage.setItem('irontrack:local-data', JSON.stringify({ program: p, sessions: [s], measurements: [], meals: [], dietPlan: null, spreadsheetId: '', savedMeals: [], water: {} }));
  }, { p: program, s: session, exp: NOW + 600 * MIN });
  await page.goto('./');
  await nav(page, 'Progressi');
  await expect(page.getByRole('button', { name: /· Petto/ })).toBeVisible();
  await page.clock.runFor(12 * MIN);
  expect(reads).toBe(0);
});

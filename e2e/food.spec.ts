import { test, expect, nav, expectToast } from './fixtures';
import type { Page } from '@playwright/test';

const CODE = '8001234567897';
const PRODUCTS: Record<string, object> = {
  // nome italiano vuoto e calorie mancanti: i due difetti più comuni
  [CODE]: { code: CODE, product_name_it: '', product_name: 'Biscotti integrali', brands: 'Marca', nutriments: { proteins_100g: 8, carbohydrates_100g: 65, fat_100g: 16, fiber_100g: 6, sugars_100g: 20, salt_100g: 0.8 } }
};

async function start(page: Page, meals: object[] = [], url = './') {
  await page.route('https://world.openfoodfacts.org/**', (route) => {
    const code = route.request().url().match(/product\/(\d+)/)?.[1] ?? '';
    return PRODUCTS[code] ? route.fulfill({ json: { status: 1, product: PRODUCTS[code] } }) : route.fulfill({ status: 404, json: { status: 0 } });
  });
  await page.addInitScript((list) => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem('irontrack:guest', 'true');
    localStorage.setItem('irontrack:local-data', JSON.stringify({ sessions: [], measurements: [], meals: list, dietPlan: null, spreadsheetId: '', savedMeals: [], water: {} }));
  }, meals);
  await page.goto(url);
}

const consent = async (page: Page) => {
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: /^Acconsento/ }).click();
};
const savedMeals = (page: Page) => page.evaluate(() => (JSON.parse(localStorage.getItem('irontrack:local-data')!) as { meals: Record<string, unknown>[] }).meals);

test('prodotto senza calorie: calcolate dai macro, grammi modificabili, poi si ritrova intero tra i più usati', async ({ page, pageErrors }) => {
  await start(page);
  await nav(page, 'Pasti');
  await page.getByRole('button', { name: 'Aggiungi cibo' }).click();
  const dialog = page.getByRole('dialog', { name: 'Aggiungi cibo' });
  await dialog.getByRole('button', { name: 'Cerca un alimento o un prodotto' }).click();
  await dialog.getByLabel('Codice a barre', { exact: true }).fill(CODE);
  await dialog.getByRole('button', { name: 'Cerca', exact: true }).click();
  await expect(dialog).toContainText('Marca · Biscotti integrali');
  await expect(dialog).toContainText('≈ 448 kcal');
  await dialog.getByLabel('Quantità mangiata (g)').fill('50');
  await dialog.getByRole('button', { name: 'Usa', exact: true }).click();
  await expect(dialog.getByLabel('Calorie (kcal) ≈')).toHaveValue('224');
  await expect(dialog).toContainText('le ho calcolate da proteine, carboidrati e grassi');
  await page.screenshot({ path: 'e2e-results/cibo-prodotto.png' });
  // cambiare i grammi una cifra alla volta non deve accumulare arrotondamenti
  await dialog.getByLabel('Quantità (g)').fill('');
  await dialog.getByLabel('Quantità (g)').pressSequentially('125');
  await expect(dialog.getByLabel('Calorie (kcal) ≈')).toHaveValue('560');
  await expect(dialog.getByLabel('Proteine (g)')).toHaveValue('10');
  await dialog.getByRole('button', { name: 'Salva' }).click();
  await consent(page);
  await expectToast(page, 'Pasto salvato');
  expect((await savedMeals(page))[0]).toMatchObject({ name: 'Marca Biscotti integrali', grams: 125, kcal: 560, kcalEstimated: true, barcode: CODE, fiberG: 7.5 });

  await page.getByRole('button', { name: 'Aggiungi cibo' }).click();
  await dialog.getByRole('button', { name: /Biscotti integrali 125 g/ }).click();
  await expect(dialog.getByLabel('Fibre (g)')).toHaveValue('7,5');
  // calorie corrette a mano: non sono più una stima, e i grammi partono da quelle
  await dialog.getByLabel('Calorie (kcal) ≈').fill('500');
  await dialog.getByLabel('Quantità (g)').fill('250');
  await expect(dialog.getByLabel('Calorie (kcal)', { exact: true })).toHaveValue('1000');
  await dialog.getByRole('button', { name: 'Salva' }).click();
  await expect.poll(async () => (await savedMeals(page)).length).toBe(2);
  expect((await savedMeals(page)).find((m) => m.grams === 250)).toMatchObject({ kcal: 1000, barcode: CODE });
  expect(pageErrors).toEqual([]);
});

test('codice a barre letto dalla fotocamera anche senza BarcodeDetector (iPhone)', async ({ page, pageErrors }) => {
  const hosts: string[] = [];
  page.on('request', (r) => { if (/\.wasm/.test(r.url())) hosts.push(new URL(r.url()).hostname); });
  await page.addInitScript((code) => {
    delete (window as { BarcodeDetector?: unknown }).BarcodeDetector;
    // al posto della fotocamera: un video con il codice a barre EAN-13 disegnato
    const L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
    const invert = (s: string) => [...s].map((b) => (b === '1' ? '0' : '1')).join('');
    const G = L.map((s) => [...invert(s)].reverse().join(''));
    const PARITY = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];
    const d = [...code].map(Number);
    const bits = `101${d.slice(1, 7).map((n, i) => (PARITY[d[0]][i] === 'L' ? L : G)[n]).join('')}01010${d.slice(7).map((n) => invert(L[n])).join('')}101`;
    navigator.mediaDevices.getUserMedia = async () => {
      const canvas = document.createElement('canvas');
      canvas.width = 640; canvas.height = 360;
      const c = canvas.getContext('2d')!;
      const draw = () => {
        c.fillStyle = '#fff'; c.fillRect(0, 0, 640, 360);
        c.fillStyle = '#000';
        [...bits].forEach((b, i) => { if (b === '1') c.fillRect(130 + i * 4, 90, 4, 180); });
      };
      draw();
      setInterval(draw, 100);
      return canvas.captureStream(10);
    };
  }, CODE);
  await start(page);
  await nav(page, 'Pasti');
  await page.getByRole('button', { name: 'Aggiungi cibo' }).click();
  const dialog = page.getByRole('dialog', { name: 'Aggiungi cibo' });
  await dialog.getByRole('button', { name: 'Cerca un alimento o un prodotto' }).click();
  await dialog.getByRole('button', { name: 'Scansiona il codice a barre' }).click();
  await expect(dialog).toContainText('Marca · Biscotti integrali', { timeout: 20_000 });
  // il lettore arriva dal sito di Ferro, non da un CDN
  expect([...new Set(hosts)]).toEqual(['localhost']);
  expect(pageErrors).toEqual([]);
});

test('pasto da un link di Claude: si controlla, si conferma, si salva una volta', async ({ page, pageErrors }) => {
  const link = './#pasto=pranzo&cibo=Pasta+al+pomodoro;250;380;12;70;5;4;8;1&cibo=Mela;150;78;0.4;20;0.3&cibo=Grissini;30;';
  await start(page, [], link);
  const dialog = page.getByRole('dialog', { name: 'Pasto da confermare' });
  await expect(dialog).toBeVisible();
  // i dati spariscono dall'indirizzo e niente è salvato prima della conferma
  expect(page.url()).not.toContain('cibo');
  expect(await savedMeals(page)).toEqual([]);
  await expect(dialog.getByLabel('Pasto', { exact: true })).toHaveValue('pranzo');
  const add = dialog.getByRole('button', { name: 'Aggiungi al diario' });
  await expect(add).toBeDisabled();
  await dialog.getByRole('listitem', { name: 'Grissini' }).getByRole('button', { name: 'Togli Grissini' }).click();
  await dialog.getByRole('listitem', { name: 'Pasta al pomodoro' }).getByLabel('Quantità (g)').fill('125');
  await expect(dialog.getByRole('listitem', { name: 'Pasta al pomodoro' }).getByLabel('Calorie (kcal)')).toHaveValue('190');
  await expect(dialog).toContainText('268 kcal');
  await page.screenshot({ path: 'e2e-results/cibo-link.png' });
  await add.click();
  await consent(page);
  await expectToast(page, 'Aggiunti 2 cibi');
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Pranzo' })).toContainText('Mela');
  expect(await savedMeals(page)).toHaveLength(2);
  expect((await savedMeals(page)).find((m) => m.name === 'Pasta al pomodoro')).toMatchObject({ grams: 125, kcal: 190, proteinG: 6, mealType: 'pranzo', source: 'link' });

  // ricaricando non torna; incollando di nuovo lo stesso pasto avvisa
  await page.reload();
  await nav(page, 'Pasti');
  await expect(dialog).toHaveCount(0);
  await page.getByRole('button', { name: 'Da Claude o altri assistenti' }).click();
  const help = page.getByRole('dialog', { name: 'Pasti da Claude o altri assistenti' });
  await page.screenshot({ path: 'e2e-results/cibo-assistente.png' });
  await help.getByLabel('Se il link non apre Ferro, incollalo qui').fill('niente link');
  await help.getByRole('button', { name: 'Leggi il pasto' }).click();
  await expect(help.getByRole('alert')).toContainText('Non trovo un link');
  await help.getByLabel('Se il link non apre Ferro, incollalo qui').fill('Ecco: [Apri in Ferro](https://ferroworkout.com/pasto/#pasto=pranzo&cibo=Mela;150;78;0.4;20;0.3)');
  await help.getByRole('button', { name: 'Leggi il pasto' }).click();
  await expect(dialog).toContainText('Questo pasto è già nel diario');
  await dialog.getByRole('button', { name: 'Non aggiungere' }).click();
  await expect(dialog).toHaveCount(0);
  expect(await savedMeals(page)).toHaveLength(2);
  expect(pageErrors).toEqual([]);
});

test('link del pasto senza accesso: aspetta che si entri', async ({ page, pageErrors }) => {
  await page.goto('./#pasto=cena&cibo=Mela;150;78');
  const dialog = page.getByRole('dialog', { name: 'Pasto da confermare' });
  await expect(page.getByRole('button', { name: /senza account/i })).toBeVisible();
  await expect(dialog).toHaveCount(0);
  await page.getByRole('button', { name: /senza account/i }).click();
  await expect(dialog.getByLabel('Pasto', { exact: true })).toHaveValue('cena');
  expect(pageErrors).toEqual([]);
});

import { test, expect, nav } from './fixtures';
import { MARIO, getDoc, grantSheetsToken, loginWithGoogle, uidOf } from './emulator';
import { FakeSheets } from './fakeSheets';
import { MISURE, SHEET } from '../src/lib/__tests__/fixtures';

// ID della stessa forma di quelli veri (44 caratteri): il link del coach rifiuta gli ID troppo corti
const ID = '1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_abcde';
const DIALOG = 'Scheda del coach da Google Sheets';

test.describe('Link della scheda mandato dal coach', () => {
  test('senza account: il link resta in attesa, dopo l\'accesso si apre la scheda indicata e si collega', async ({ page }) => {
    const sheets = new FakeSheets({ 'Log carichi': [['x']], ALLENAMENTO: SHEET, MISURE }, ID);
    await sheets.install(page);
    await page.goto(`./?scheda=${ID}&tab=ALLENAMENTO`);
    // i parametri spariscono dall'indirizzo, il link resta salvato
    await expect.poll(() => page.url()).not.toContain('scheda=');
    expect(await page.evaluate(() => localStorage.getItem('irontrack:coach-link'))).toContain(ID);

    await loginWithGoogle(page, MARIO);
    const dialog = page.getByRole('dialog', { name: DIALOG });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('textbox')).toHaveValue(new RegExp(`/scheda/\\?id=${ID}&tab=ALLENAMENTO`));
    await expect(dialog).toContainText('Il tuo coach ti ha mandato la scheda');

    await grantSheetsToken(page);
    await dialog.getByRole('button', { name: 'Apri foglio' }).click();
    // si sceglie la scheda del link, non la prima del foglio
    await expect(dialog.getByRole('combobox')).toHaveValue('ALLENAMENTO');
    await dialog.getByRole('button', { name: 'Leggi la scheda' }).click();
    await expect(dialog).toContainText('Programma palestra', { ignoreCase: true });
    await page.getByRole('button', { name: 'Usa questa scheda' }).click();

    const uid = await uidOf(MARIO);
    await expect.poll(async () => (await getDoc(`users/${uid}`))?.spreadsheetId).toBe(ID);
    // usato una volta: non si riapre più
    expect(await page.evaluate(() => localStorage.getItem('irontrack:coach-link'))).toBeNull();
    await page.reload();
    await expect(page.getByRole('button', { name: 'Account e impostazioni' })).toBeVisible();
    await expect(page.getByRole('dialog', { name: DIALOG })).toHaveCount(0);
  });

  test('con accesso già fatto: il foglio si apre da solo', async ({ page }) => {
    const sheets = new FakeSheets({ Altro: [['x']], ALLENAMENTO: SHEET }, ID);
    await sheets.install(page);
    await page.goto('./');
    await loginWithGoogle(page, MARIO);
    await grantSheetsToken(page);

    await page.goto(`./?scheda=${ID}&tab=allenamento`);
    const dialog = page.getByRole('dialog', { name: DIALOG });
    await expect(dialog.getByRole('combobox')).toHaveValue('ALLENAMENTO');
    // chiuso senza usarlo: il link si dimentica
    await dialog.getByRole('button', { name: 'Chiudi' }).click();
    await expect(dialog).toHaveCount(0);
    expect(await page.evaluate(() => localStorage.getItem('irontrack:coach-link'))).toBeNull();
  });

  test('si incolla il messaggio del coach con il link dentro', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const sheets = new FakeSheets({ ALLENAMENTO: SHEET }, ID);
    await sheets.install(page);
    await page.goto('./');
    await loginWithGoogle(page, MARIO);
    await grantSheetsToken(page);
    await page.evaluate((id) => navigator.clipboard.writeText(`Ecco la tua scheda su Ferro: apri il link dal telefono. https://palestra-kohl.vercel.app/scheda/?id=${id}&tab=ALLENAMENTO`), ID);

    await nav(page, 'Scheda');
    await page.getByRole('button', { name: 'Collega la scheda del coach' }).click();
    const dialog = page.getByRole('dialog', { name: DIALOG });
    await dialog.getByRole('button', { name: 'Incolla' }).click();
    await dialog.getByRole('button', { name: 'Apri foglio' }).click();
    await expect(dialog.getByRole('combobox')).toHaveValue('ALLENAMENTO');
  });
});

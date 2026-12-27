import type { Page } from '@playwright/test';
import { test, expect, nav, openMeasures, openAccount, expectToast } from './fixtures';
import { MARIO, getDoc, grantSheetsToken, loginWithGoogle, uidOf } from './emulator';
import { FakeSheets, SHEET_LINK } from './fakeSheets';
import { FakeDrive } from './fakeDrive';
import { MISURE, SHEET } from '../src/lib/__tests__/fixtures';

const TITLE = 'Foto per il coach';

/** Foto finta 1500×2000 con un blocco EXIF (dove i telefoni mettono la posizione). */
async function jpeg(page: Page): Promise<Buffer> {
  const data = await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 1500; c.height = 2000;
    const x = c.getContext('2d')!;
    x.fillStyle = '#c33'; x.fillRect(0, 0, 1500, 500);
    x.fillStyle = '#36a'; x.fillRect(0, 500, 1500, 1500);
    return c.toDataURL('image/jpeg').split(',')[1];
  });
  const img = Buffer.from(data, 'base64');
  const exif = Buffer.from('Exif\0\0GPS-SEGRETO');
  const head = Buffer.from([0xff, 0xe1, 0, exif.length + 2]);
  return Buffer.concat([img.subarray(0, 2), head, exif, img.subarray(2)]);
}

async function setup(page: Page) {
  const sheets = new FakeSheets({ ALLENAMENTO: SHEET, MISURE });
  const drive = new FakeDrive();
  await sheets.install(page);
  await drive.install(page);
  await page.goto('./');
  await loginWithGoogle(page, MARIO);
  await grantSheetsToken(page);
  await nav(page, 'Scheda');
  await page.getByRole('button', { name: 'Collega la scheda del coach' }).click();
  const link = page.getByRole('dialog', { name: 'Scheda del coach da Google Sheets' });
  await link.getByRole('textbox').fill(SHEET_LINK);
  await link.getByRole('button', { name: 'Apri foglio' }).click();
  await link.getByRole('button', { name: 'Leggi la scheda' }).click();
  await page.getByRole('button', { name: 'Usa questa scheda' }).click();
  await expect(link).toHaveCount(0);
  await openMeasures(page);
  // il consenso ai dati sanitari è un'altra cosa: qui non serve
  await page.getByRole('button', { name: 'Nuove foto' }).click();
  return { sheets, drive, dialog: page.getByRole('dialog', { name: TITLE }), photo: await jpeg(page) };
}

async function acceptConsent(page: Page) {
  const d = page.getByRole('dialog', { name: TITLE });
  await d.getByRole('checkbox').first().check();
  await expect(d.getByRole('button', { name: 'Acconsento' })).toBeDisabled();
  await d.getByRole('checkbox').last().check();
  await d.getByRole('button', { name: 'Acconsento' }).click();
}

test.describe('Foto dei progressi per il coach (Drive e Fogli simulati)', () => {
  test('consenso, invio, riga nel foglio, revoca ed eliminazione', async ({ page }) => {
    const { sheets, drive, dialog, photo } = await setup(page);
    await acceptConsent(page);
    const send = dialog.getByRole('button', { name: 'Invia al coach' });
    await expect(send).toBeDisabled();
    await dialog.getByLabel('Galleria: Fronte').setInputFiles({ name: 'a.jpg', mimeType: 'image/jpeg', buffer: photo });
    await dialog.getByLabel('Galleria: Schiena').setInputFiles({ name: 'b.jpg', mimeType: 'image/jpeg', buffer: photo });
    await dialog.getByRole('group', { name: 'Fronte' }).getByRole('slider').fill('25');
    await dialog.getByLabel('Nota per il coach').fill('A digiuno');
    await dialog.getByLabel('Email Google del coach').fill('Coach@Example.com');
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/invio.png` });
    await send.click();
    await expectToast(page, 'Foto inviate al coach');

    // Drive: cartella condivisa in sola lettura, due foto rimpicciolite, senza EXIF, la prima tagliata in alto
    expect([...drive.permissions.values()]).toEqual([expect.objectContaining({ email: 'coach@example.com', role: 'reader' })]);
    const [front, back] = drive.photos();
    expect(front.name).toMatch(/fronte\.jpg$/);
    expect(front.meta.copyRequiresWriterPermission).toBe(true);
    expect(front.body!.includes('GPS-SEGRETO')).toBe(false);
    const size = (b: Buffer) => page.evaluate(async (d) => { const i = await createImageBitmap(await (await fetch(`data:image/jpeg;base64,${d}`)).blob()); return [i.width, i.height]; }, b.toString('base64'));
    expect(await size(front.body!)).toEqual([1500, 1500]);
    expect(await size(back.body!)).toEqual([1200, 1600]);

    // foglio: scheda «Foto app», la scheda del coach non si tocca
    const rows = sheets.tabs.get('Foto app')!;
    expect(rows).toHaveLength(2);
    expect(rows[1].slice(3)).toEqual(['Apri foto', '', 'Apri foto', 'A digiuno']);
    expect(sheets.links.get('Foto app|1|3')).toBe(`https://drive.google.com/file/d/${front.id}/view`);
    expect(sheets.writes).toEqual([]);

    // cloud: solo riferimenti
    const uid = await uidOf(MARIO);
    await expect.poll(async () => ((await getDoc(`users/${uid}`))?.photos as { entries: unknown[] })?.entries.length).toBe(1);

    // dopo il ricaricamento c'è ancora; revoca da Account e dati
    await page.reload();
    await openMeasures(page);
    await expect(page.getByRole('link', { name: 'Schiena' })).toHaveAttribute('href', new RegExp(back.id));
    if (process.env.SHOTS) { await page.getByRole('link', { name: 'Schiena' }).scrollIntoViewIfNeeded(); await page.screenshot({ path: `${process.env.SHOTS}/elenco.png` }); }
    const account = await openAccount(page);
    await expect(account).toContainText('Le può aprire coach@example.com');
    await account.getByRole('button', { name: 'Togli l’accesso al coach' }).click();
    await expect(account).toContainText('Al momento nessun coach può aprirle.');
    expect(drive.permissions.size).toBe(0);
    await expect.poll(async () => ((await getDoc(`users/${uid}`))?.photos as Record<string, unknown>)?.permissionId).toBeUndefined();
    await account.getByRole('button', { name: 'Chiudi' }).click();

    // elimina la singola voce: via da Drive, collegamenti e nota via dal foglio
    await page.getByRole('button', { name: 'Elimina foto' }).click();
    await expectToast(page, 'Foto eliminate');
    expect(drive.photos()).toEqual([]);
    await expect.poll(() => sheets.tabs.get('Foto app')![1].slice(3)).toEqual(['Eliminata', '', 'Eliminata', '']);

    // elimina tutto: cartella e consenso
    await openAccount(page);
    await account.getByRole('button', { name: 'Elimina tutte le foto' }).click();
    await expect(account.getByRole('heading', { name: TITLE })).toHaveCount(0);
    expect(drive.files.size).toBe(0);
    await expect.poll(async () => (await getDoc(`users/${uid}`))?.photos).toBeUndefined();
  });

  test('se un caricamento fallisce non resta niente a metà e si può riprovare', async ({ page }) => {
    const { sheets, drive, dialog, photo } = await setup(page);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/consenso.png` });
    await acceptConsent(page);
    drive.failAfterUploads = 1;
    for (const p of ['Fronte', 'Lato']) await dialog.getByLabel(`Galleria: ${p}`).setInputFiles({ name: 'a.jpg', mimeType: 'image/jpeg', buffer: photo });
    await dialog.getByLabel('Email Google del coach').fill('coach@example.com');
    await dialog.getByRole('button', { name: 'Invia al coach' }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'Il tuo Google Drive è pieno' })).toBeVisible();
    expect(drive.photos()).toEqual([]);
    expect(sheets.tabs.has('Foto app')).toBe(false);

    drive.failAfterUploads = Infinity;
    await dialog.getByRole('button', { name: 'Invia al coach' }).click();
    await expectToast(page, 'Foto inviate al coach');
    expect(drive.photos()).toHaveLength(2);
    // stessa cartella e stesso permesso di prima
    expect(drive.permissions.size).toBe(1);
    expect(drive.files.size).toBe(3);
  });
});

import { devices } from '@playwright/test';
import { test, expect, openAccount, expectToast } from './fixtures';
import { authUsers, listDocs } from './emulator';

const ANNA = { email: 'anna.prova@example.com', password: 'password-di-prova' };

// iPhone simulato (user agent e schermo di Safari su iPhone) nel Chromium dei test
test.use({ userAgent: devices['iPhone 13'].userAgent, viewport: { width: 390, height: 844 } });

test('segnalazione di errore anonima: arriva una volta, senza uid né email, e resta copiabile', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('button', { name: 'Usa email e password' }).click();
  await page.getByRole('button', { name: 'Non hai un account? Registrati' }).click();
  const form = page.getByRole('form', { name: 'Crea un account' });
  await form.getByLabel('Email').fill(ANNA.email);
  await form.getByLabel('Password').fill(ANNA.password);
  await form.getByRole('button', { name: 'Crea account' }).click();
  await expectToast(page, 'Account creato');
  const uid = (await authUsers())[0].localId;

  const boom = () =>
    page.evaluate(() => {
      setTimeout(() => {
        throw new TypeError('Prova segnalazione per anna.prova@example.com');
      });
    });
  await boom();
  await expect.poll(async () => (await listDocs('errorReports')).length, { timeout: 15_000 }).toBe(1);
  const [{ id, data }] = await listDocs('errorReports');
  expect(id).toMatch(/_ios-web_/);
  expect(data).toMatchObject({ kind: 'error', platform: 'ios-web', count: 1 });
  expect(data.message).toBe('TypeError: Prova segnalazione per [email]');
  expect(JSON.stringify(data)).not.toContain(uid);
  expect(JSON.stringify(data)).not.toContain('anna');

  // lo stesso errore lo stesso giorno non riparte
  await boom();
  await page.waitForTimeout(1500);
  expect((await listDocs('errorReports'))[0].data.count).toBe(1);

  const account = await openAccount(page);
  await expect(account.getByRole('button', { name: 'Copia gli ultimi errori (1)' })).toBeVisible();
  // spento l'interruttore, non parte più nulla
  await account.getByLabel('Invia gli errori in forma anonima').uncheck();
  await page.evaluate(() => {
    setTimeout(() => {
      throw new Error('Altro errore');
    });
  });
  await page.waitForTimeout(1500);
  expect(await listDocs('errorReports')).toHaveLength(1);
});

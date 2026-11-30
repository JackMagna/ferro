import { test, expect, openAccount, doWorkout, expectToast } from './fixtures';
import { MARIO, authUsers, getDoc, listDocs, loginWithGoogle } from './emulator';

const ANNA = { email: 'anna.prova@example.com', password: 'password-di-prova', name: 'Anna' };

async function emailForm(page: import('@playwright/test').Page) {
  await page.getByRole('button', { name: 'Usa email e password' }).click();
  return page.getByRole('form', { name: 'Accedi con email' });
}

test.describe('Accesso con email e password', () => {
  test('registrazione, uscita e nuovo accesso con la password', async ({ page, pageErrors }) => {
    await page.goto('./');
    let form = await emailForm(page);
    await form.getByRole('button', { name: 'Non hai un account? Registrati' }).click();
    form = page.getByRole('form', { name: 'Crea un account' });
    await form.getByLabel('Nome (facoltativo)').fill(ANNA.name);
    await form.getByLabel('Email').fill(ANNA.email);
    await form.getByLabel('Password').fill('corta');
    await form.getByRole('button', { name: 'Crea account' }).click();
    await expect(form.getByRole('alert')).toContainText('almeno 8 caratteri');
    await form.getByLabel('Password').fill(ANNA.password);
    await form.getByRole('button', { name: 'Crea account' }).click();
    await expectToast(page, 'Account creato');
    expect((await authUsers()).map((u) => u.email)).toEqual([ANNA.email]);

    let account = await openAccount(page);
    await expect(account).toContainText('Email e password · email non verificata');
    await account.getByRole('button', { name: 'Esci' }).click();

    form = await emailForm(page);
    await form.getByLabel('Email').fill(ANNA.email);
    await form.getByLabel('Password').fill('sbagliata-123');
    await form.getByRole('button', { name: 'Accedi', exact: true }).click();
    await expect(form.getByRole('alert')).toContainText('Email o password non corrette');
    await form.getByLabel('Password').fill(ANNA.password);
    await form.getByRole('button', { name: 'Accedi', exact: true }).click();
    await expectToast(page, 'Ciao Anna');
    account = await openAccount(page);
    await expect(account).toContainText(ANNA.email);
    expect(pageErrors).toEqual([]);
  });

  test('password dimenticata: manda il link senza dire se l\'account esiste', async ({ page }) => {
    await page.goto('./');
    const form = await emailForm(page);
    await form.getByRole('button', { name: 'Password dimenticata?' }).click();
    const reset = page.getByRole('form', { name: 'Nuova password' });
    await reset.getByLabel('Email').fill('nessuno@example.com');
    await reset.getByRole('button', { name: 'Manda il link' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Se esiste un account' })).toBeVisible();
  });

  test('chi entra con Google aggiunge una password e poi entra con quella, stessi dati', async ({ page }) => {
    await page.goto('./');
    await loginWithGoogle(page, MARIO);
    await doWorkout(page, 1);
    let account = await openAccount(page);
    await account.getByRole('button', { name: 'Aggiungi una password' }).click();
    await account.getByLabel(`Nuova password per ${MARIO.email}`).fill('password-di-mario');
    await account.getByRole('button', { name: 'Salva password' }).click();
    await expectToast(page, 'Password aggiunta');
    await account.getByRole('button', { name: 'Esci' }).click();

    const form = await emailForm(page);
    await form.getByLabel('Email').fill(MARIO.email);
    await form.getByLabel('Password').fill('password-di-mario');
    await form.getByRole('button', { name: 'Accedi', exact: true }).click();
    await expectToast(page, 'Ciao Mario');
    expect(await authUsers()).toHaveLength(1);
    account = await openAccount(page);
    await expect(account).toContainText('Google');
    await expect(account).toContainText('Email e password');
  });

  test('eliminazione dell\'account con la password', async ({ page }) => {
    await page.goto('./');
    let form = await emailForm(page);
    await form.getByRole('button', { name: 'Non hai un account? Registrati' }).click();
    form = page.getByRole('form', { name: 'Crea un account' });
    await form.getByLabel('Email').fill(ANNA.email);
    await form.getByLabel('Password').fill(ANNA.password);
    await form.getByRole('button', { name: 'Crea account' }).click();
    await expectToast(page, 'Account creato');
    await doWorkout(page, 1);
    const uid = (await authUsers())[0].localId;
    await expect.poll(async () => (await listDocs(`users/${uid}/sessions`)).length).toBe(1);

    const account = await openAccount(page);
    await account.getByRole('button', { name: 'Elimina account e dati' }).click();
    await account.getByLabel('Scrivi la password per confermare').fill(ANNA.password);
    await account.getByRole('button', { name: 'Elimina account e dati' }).click();
    await expect(page.getByRole('button', { name: 'Accedi con Google' })).toBeVisible({ timeout: 20_000 });
    await expect.poll(async () => (await authUsers()).length).toBe(0);
    expect(await getDoc(`users/${uid}`)).toBeNull();
  });
});

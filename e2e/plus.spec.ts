import { test, expect, openAccount, expectToast } from './fixtures';
import { authUsers, setBooleans } from './emulator';

const ANNA = { email: 'anna.prova@example.com', password: 'password-di-prova' };

test.use({ viewport: { width: 390, height: 844 } });

test('Ferro Plus: compare solo all’account acceso dalla console e sparisce quando si spegne', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('button', { name: 'Usa email e password' }).click();
  await page.getByRole('button', { name: 'Non hai un account? Registrati' }).click();
  const form = page.getByRole('form', { name: 'Crea un account' });
  await form.getByLabel('Email').fill(ANNA.email);
  await form.getByLabel('Password').fill(ANNA.password);
  await form.getByRole('button', { name: 'Crea account' }).click();
  await expectToast(page, 'Account creato');
  const uid = (await authUsers())[0].localId;

  const account = await openAccount(page);
  const plus = account.getByRole('region', { name: 'Ferro Plus' });
  await expect(account.getByRole('heading', { name: 'Aspetto' })).toBeVisible();
  await expect(plus).toHaveCount(0);

  // acceso a pagina aperta, come dalla console
  await setBooleans(`plus/${uid}`, { active: true });
  await expect(plus).toBeVisible();
  await plus.getByRole('radio', { name: 'Viola' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-accent', 'viola');
  await expect(plus.getByText('Funziona solo nell’app Android.')).toBeVisible();

  // resta giusto anche dopo aver ricaricato
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-accent', 'viola');

  await setBooleans(`plus/${uid}`, { active: false });
  await expect(page.locator('html')).not.toHaveAttribute('data-accent', 'viola');
  await expect((await openAccount(page)).getByRole('region', { name: 'Ferro Plus' })).toHaveCount(0);
});

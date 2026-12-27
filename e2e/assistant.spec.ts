import { createHash, randomBytes } from 'node:crypto';
import type { Page } from '@playwright/test';
import { test, expect, nav, expectToast, openAccount } from './fixtures';
import { MARIO, getDoc, listDocs, loginWithGoogle, uidOf } from './emulator';

/**
 * Collegamento con Claude dal vero, tranne Claude: le funzioni del sito (api/) girano qui dentro contro gli emulatori,
 * il browser le raggiunge con page.route e il test fa la parte del connettore.
 */
const SITE = 'http://localhost:5174';
const CLIENT = 'https://claude.ai/oauth/mcp-oauth-client-metadata';
const CALLBACK = 'https://claude.ai/api/mcp/auth_callback';
type Handler = { fetch(request: Request): Promise<Response> };
let oauth: Handler;
let mcp: Handler;
const realFetch = globalThis.fetch;

test.beforeAll(async () => {
  process.env.FERRO_MCP_EMULATOR = '1';
  process.env.FERRO_MCP_SITE = SITE;
  process.env.FERRO_MCP_KEY = randomBytes(32).toString('base64url');
  globalThis.fetch = async (input, init) =>
    String(input) === CLIENT ? Response.json({ client_id: CLIENT, client_name: 'Claude', redirect_uris: [CALLBACK] }) : realFetch(input, init);
  oauth = (await import('../api/oauth/[azione].js')).default;
  mcp = (await import('../api/mcp.js')).default;
});
test.afterAll(() => {
  globalThis.fetch = realFetch;
});

/** Apre la pagina di consenso come farebbe l'assistente. */
async function openConsent(page: Page, app = { name: 'Claude', id: CLIENT, callback: CALLBACK }) {
  await page.route('**/api/oauth/**', async (route) => {
    const r = route.request();
    const res = await oauth.fetch(new Request(r.url(), { method: r.method(), headers: await r.allHeaders(), body: r.postData() ?? undefined }));
    await route.fulfill({ status: res.status, contentType: 'application/json', body: await res.text() });
  });
  await page.route(`${app.callback}**`, (route) => route.fulfill({ body: 'Tornato' }));
  const verifier = randomBytes(40).toString('base64url');
  const q = new URLSearchParams({
    client_id: app.id, redirect_uri: app.callback, response_type: 'code', state: 'stato', resource: `${SITE}/mcp`,
    code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256'
  });
  await page.goto(`collega.html?${q}`);
  await expect(page.getByRole('heading', { name: `Collegare ${app.name} a Ferro?` })).toBeVisible();
  return verifier;
}

/** Tocca «Collega» e scambia il codice con il gettone. */
async function connect(page: Page, verifier: string, app = { id: CLIENT, callback: CALLBACK }): Promise<string> {
  await page.getByRole('button', { name: 'Collega', exact: true }).click();
  await page.waitForURL(`${app.callback}**`);
  const code = new URL(page.url()).searchParams.get('code')!;
  const res = await oauth.fetch(new Request(`${SITE}/api/oauth/token`, { method: 'POST', body: new URLSearchParams({ grant_type: 'authorization_code', client_id: app.id, redirect_uri: app.callback, code, code_verifier: verifier }) }));
  expect(res.status).toBe(200);
  return ((await res.json()) as { access_token: string }).access_token;
}

const post = (token: string, method: string, params: object) =>
  mcp.fetch(new Request(`${SITE}/mcp`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', 'MCP-Protocol-Version': '2025-06-18' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params })
  }));
async function use(token: string, name: string, args: object = {}) {
  const text = await (await post(token, 'tools/call', { name, arguments: args })).text();
  const { result } = JSON.parse(text.startsWith('{') ? text : text.split('\n').find((l) => l.startsWith('data: {'))!.slice(6)) as { result: { isError?: boolean; content: { text: string }[] } };
  expect(result.isError, result.content[0].text).not.toBe(true);
  return JSON.parse(result.content[0].text);
}
const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Rome' });

/** Dà a Ferro il consenso sui dati sanitari salvando un po' d'acqua. */
async function giveHealthConsent(page: Page, uid: string) {
  await nav(page, 'Pasti');
  await page.getByRole('button', { name: 'Bicchiere 250 ml' }).click();
  await page.getByRole('dialog', { name: 'I tuoi dati sulla salute' }).getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Acconsento' }).click();
  await expect.poll(async () => (await getDoc(`users/${uid}`))?.consent).toBeTruthy();
}

test('Claude legge, prepara e la persona conferma in Ferro; poi si scollega', async ({ page, pageErrors }) => {
  await page.goto('./');
  await loginWithGoogle(page, MARIO);
  const uid = await uidOf(MARIO);
  await giveHealthConsent(page, uid);

  const verifier = await openConsent(page);
  const health = page.getByRole('checkbox', { name: /Leggere i dati sulla salute/ });
  await expect(health).not.toBeChecked();
  await health.check();
  await page.screenshot({ path: 'e2e-results/claude-consenso.png', fullPage: true });
  const token = await connect(page, verifier);

  const seen = await use(token, 'get_overview');
  expect(seen).toMatchObject({ today: today(), access: { health_and_food: true, proposals: true } });
  const program = await use(token, 'get_program', { week: 1 });
  const [day] = program.days;
  await use(token, 'propose_meal', { date: today(), meal: 'pranzo', foods: [{ name: 'Riso con pollo', grams: 300, kcal: 450, protein_g: 35 }] });
  await use(token, 'propose_water', { date: today(), ml: 500 });
  await use(token, 'propose_workout', { date: today(), title: 'Prova', minutes: 45, program_day_id: day.id, program_week: 1, exercises: [{ name: day.exercises[0].name, sets: [{ weight_kg: 60, reps: 8 }, { weight_kg: 60, reps: 7 }] }] });
  await use(token, 'propose_program', { title: 'Scheda di Claude', total_weeks: 4, days: [{ title: 'Tutto il corpo', exercises: [{ name: 'Squat', prescription: '4x8', week_overrides: { 4: '2x8' } }] }] });
  // niente è entrato nei dati veri
  expect(await listDocs(`users/${uid}/meals`)).toEqual([]);
  expect(await listDocs(`users/${uid}/sessions`)).toEqual([]);

  await page.goto('./');
  await expect(page.getByText('Claude ha preparato 4 cose')).toBeVisible();
  await page.getByRole('button', { name: 'Vedi' }).click();
  const inbox = page.getByRole('dialog', { name: 'Da confermare' });
  await page.screenshot({ path: 'e2e-results/claude-proposte.png' });

  await inbox.getByRole('listitem', { name: 'Acqua' }).getByRole('button', { name: 'Aggiungi' }).click();
  await expectToast(page, 'Acqua aggiunta');
  await inbox.getByRole('listitem', { name: 'Prova' }).getByRole('button', { name: 'Aggiungi' }).click();
  await expectToast(page, 'Allenamento salvato: 2 serie');
  await inbox.getByRole('listitem', { name: 'Pranzo' }).getByRole('button', { name: 'Controlla' }).click();
  await page.getByRole('dialog', { name: 'Pasto da confermare' }).getByRole('button', { name: 'Aggiungi al diario' }).click();
  await expectToast(page, 'Aggiunto 1 cibo');
  const before = (await getDoc(`users/${uid}`))!.program as { title: string };
  await page.getByRole('button', { name: 'Vedi' }).click();
  await inbox.getByRole('button', { name: 'Usa questa scheda' }).click();
  await expect(page.getByRole('heading', { name: 'Scheda di Claude' })).toBeVisible();

  await expect.poll(async () => (await getDoc(`users/${uid}`))?.proposals).toEqual({});
  expect((await getDoc(`users/${uid}`))!.water).toEqual({ [today()]: 750 });
  expect((await listDocs(`users/${uid}/meals`))[0].data).toMatchObject({ name: 'Riso con pollo', kcal: 450, mealType: 'pranzo', source: 'link' });
  expect((await listDocs(`users/${uid}/sessions`))[0].data).toMatchObject({ dayId: day.id, weekNumber: 1, totalVolumeKg: 900 });
  expect((await use(token, 'get_workouts')).workouts[0].exercises[0].sets).toEqual(['60 kg × 8', '60 kg × 7']);

  // la scheda di prima si riprende
  await expect(page.getByText('Scheda messa da parte')).toBeVisible();
  await page.screenshot({ path: 'e2e-results/claude-scheda.png', fullPage: true });
  await page.getByRole('button', { name: 'Riprendi', exact: true }).click();
  await expectToast(page, 'Scheda ripresa');
  await expect.poll(async () => ((await getDoc(`users/${uid}`))!.program as { title: string }).title).toBe(before.title);

  // scollegato da Ferro: la richiesta dopo è rifiutata
  const account = await openAccount(page);
  await expect(account.getByText('Allenamenti e scheda, dati sulla salute, proposte')).toBeVisible();
  await account.getByRole('button', { name: 'Scollega', exact: true }).click();
  await expect.poll(async () => (await getDoc(`users/${uid}`))?.assistants).toEqual({});
  expect((await post(token, 'tools/list', {})).status).toBe(401);
  expect(pageErrors).toEqual([]);
});

test('senza accesso chiede di entrare; senza consenso sanitario quei dati restano chiusi', async ({ page, pageErrors }) => {
  const verifier = await openConsent(page);
  const popup = page.waitForEvent('popup');
  await page.getByRole('button', { name: 'Accedi con Google' }).click();
  const google = await popup;
  await google.getByRole('button', { name: 'Add new account' }).click();
  await google.locator('#email-input').fill(MARIO.email);
  await google.locator('#display-name-input').fill(MARIO.name);
  await google.getByRole('button', { name: 'Sign in with Google.com' }).click();
  await expect(page.getByText('Connesso come')).toBeVisible();
  await expect(page.getByRole('checkbox', { name: /Leggere i dati sulla salute/ })).toBeDisabled();
  await page.getByRole('checkbox', { name: /Preparare cose da confermare/ }).uncheck();
  const token = await connect(page, verifier);
  expect((await use(token, 'get_overview')).access).toEqual({ workouts_and_program: true, health_and_food: false, proposals: false });
  expect(pageErrors).toEqual([]);
});

test('Gemini: il consenso dice che i dati vanno a Google, l’avviso dice chi ha preparato', async ({ page, pageErrors }) => {
  await page.goto('./');
  await loginWithGoogle(page, MARIO);
  const callback = 'https://oauth-redirect.googleusercontent.com/r/user_bound_custom-mcp-123-localhost';
  const verifier = await openConsent(page, { name: 'Gemini', id: 'gemini', callback });
  await expect(page.getByText(/Quello che Gemini legge passa a Google/)).toBeVisible();
  const token = await connect(page, verifier, { id: 'gemini', callback });
  await use(token, 'propose_workout', { date: today(), title: 'Corsa', exercises: [{ name: 'Corsa', sets: [{ duration_sec: 1800, distance_m: 5000 }] }] });
  await page.goto('./');
  await expect(page.getByText('Gemini ha preparato una cosa')).toBeVisible();
  const account = await openAccount(page);
  await account.getByText('Come si collega').click();
  await account.getByText('Poi accedi a Ferro').scrollIntoViewIfNeeded();
  await page.screenshot({ path: 'e2e-results/assistenti-collega.png' });
  expect(pageErrors).toEqual([]);
});

test('una richiesta non valida non mostra il consenso', async ({ page }) => {
  await openConsent(page);
  await page.goto(`collega.html?client_id=${encodeURIComponent('https://evil.example/x')}&redirect_uri=https://evil.example/`);
  await expect(page.getByRole('alert')).toContainText('non è valida');
  await expect(page.getByRole('button', { name: 'Collega', exact: true })).toHaveCount(0);
});

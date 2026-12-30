import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { leggiValore, scriviValore } from '../../../api/_lib/mcp/firebase.js';
import { cifra, decifra } from '../../../api/_lib/mcp/gettoni.js';
import { ritornoAmmesso } from '../../../api/_lib/mcp/oauth.js';
import { massimale, oggi, serie } from '../../../api/_lib/mcp/letture.js';
import oauth from '../../../api/oauth/[azione].js';
import mcp from '../../../api/mcp.js';
import { estimateOneRepMax } from '../stats';

/* Il giro completo del collegamento con gli assistenti, con Google, Firestore e claude.ai finti. */

type Loose = Record<string, any>;
const SITO = 'https://ferroworkout.com';
const CLIENTE = 'https://claude.ai/oauth/mcp-oauth-client-metadata';
const RITORNO = 'https://claude.ai/api/mcp/auth_callback';
const VERIFICA = 'v'.repeat(50);
const SFIDA = createHash('sha256').update(VERIFICA).digest('base64url');
const richiesta = { client_id: CLIENTE, redirect_uri: RITORNO, response_type: 'code', code_challenge: SFIDA, code_challenge_method: 'S256', state: 'xyz', resource: `${SITO}/mcp` };

let utente: Loose;
let raccolte: Record<string, Loose[]>;
let revocato: boolean;
let versione: number;
const chiamate: string[] = [];

const campi = (o: Loose) => (scriviValore(o) as Loose).mapValue.fields;
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status });

async function finto(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  const url = new URL(input instanceof Request ? input.url : String(input));
  chiamate.push(url.href);
  if (url.href === CLIENTE) return json({ client_id: CLIENTE, client_name: 'Claude', redirect_uris: [RITORNO] });
  if (url.hostname === 'chatgpt.com') return new Response('no', { status: 403 });
  if (url.hostname === 'securetoken.googleapis.com') {
    if (revocato || new URLSearchParams(String(init.body)).get('refresh_token') !== 'rinnovo-di-prova') return json({ error: { message: 'INVALID_REFRESH_TOKEN' } }, 400);
    return json({ id_token: 'id-di-prova', user_id: 'u1', refresh_token: 'rinnovo-di-prova', expires_in: '3600' });
  }
  if (url.hostname === 'firestore.googleapis.com') {
    if (new Headers(init.headers).get('authorization') !== 'Bearer id-di-prova') return json({ error: { status: 'UNAUTHENTICATED' } }, 401);
    if (url.pathname.endsWith(':runQuery')) {
      const q = JSON.parse(String(init.body)).structuredQuery;
      const [dal, al] = q.where.compositeFilter.filters.map((f: Loose) => f.fieldFilter.value.stringValue);
      const righe = (raccolte[q.from[0].collectionId] ?? []).filter((r) => r.date >= dal && r.date <= al).sort((a, b) => b.date.localeCompare(a.date)).slice(0, q.limit);
      return json(righe.length ? righe.map((r) => ({ document: { name: `x/${r.id}`, fields: campi(r) } })) : [{ readTime: 'ora' }]);
    }
    if (!url.pathname.endsWith(':commit')) expect(url.pathname).toMatch(/\/users\/u1$/);
    if (init.method !== 'POST') return json({ fields: campi(utente), updateTime: `v${versione}` });
    const [{ update, updateMask, currentDocument }] = JSON.parse(String(init.body)).writes;
    expect(update.name).toBe('projects/gen-lang-client-0984682805/databases/(default)/documents/users/u1');
    const attesa = currentDocument?.updateTime;
    if (attesa && attesa !== `v${versione}`) return json({ error: { status: 'FAILED_PRECONDITION' } }, 400);
    const nuovo = leggiValore({ mapValue: update }) as Loose;
    for (const percorso of updateMask.fieldPaths as string[]) {
      const parti: string[] = percorso.split('.');
      const ultima = parti.pop()!;
      const dentro = (o: Loose | undefined) => parti.reduce<Loose | undefined>((q, k) => q?.[k], o);
      const valore = dentro(nuovo)?.[ultima];
      const qui = parti.reduce<Loose>((q, k) => (q[k] ??= {}), utente);
      if (valore === undefined) delete qui[ultima];
      else qui[ultima] = valore;
    }
    versione++;
    return json({});
  }
  throw new Error(`rete non prevista: ${url.href}`);
}

beforeEach(() => {
  vi.stubEnv('FERRO_MCP_KEY', Buffer.alloc(32, 7).toString('base64url'));
  vi.stubEnv('VITE_FIREBASE_API_KEY', 'chiave-di-prova');
  vi.stubGlobal('fetch', finto);
  revocato = false;
  versione = 1;
  chiamate.length = 0;
  utente = {
    program: { title: 'Forza', trainer: 'Luca', totalWeeks: 6, guidelines: {}, days: [{ id: 'g1', title: 'Giorno A', exercises: [{ id: 'e1', name: 'Panca piana', restTimeSec: 120, weeks: { 1: '4X8', 2: '4X6' } }] }] },
    consent: { health: { version: 1, at: '2026-01-01T00:00:00Z' } }, water: {}
  };
  raccolte = {
    sessions: [{ id: 's1', date: '2026-12-20', dayId: 'g1', dayTitle: 'Giorno A', weekNumber: 1, durationMinutes: 60, avgBpm: 120, notes: [{ exerciseName: 'Panca piana', text: 'spalla dolorante' }], sets: [{ exerciseName: 'Panca piana', weightKg: 60, reps: 8 }, { exerciseName: 'Panca piana', weightKg: 62.5, reps: 6 }] }],
    meals: [{ id: 'm1', date: '2026-12-20', mealType: 'pranzo', name: 'Pasta', kcal: 380, proteinG: 12 }],
    measurements: [{ id: 'w1', date: '2026-12-20', weightKg: 80 }]
  };
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

const approva = (corpo: Loose = {}, origine = SITO) =>
  oauth.fetch(new Request(`${SITO}/api/oauth/approva`, { method: 'POST', headers: { Origin: origine, 'Content-Type': 'application/json' }, body: JSON.stringify({ richiesta, rinnovo: 'rinnovo-di-prova', salute: true, proposte: true, fuso: 'Europe/Rome', ...corpo }) }));
const gettone = (campi: Record<string, string>) => oauth.fetch(new Request(`${SITO}/api/oauth/token`, { method: 'POST', body: new URLSearchParams({ client_id: CLIENTE, ...campi }) }));
const scambia = (codice: string, altro: Record<string, string> = {}) => gettone({ grant_type: 'authorization_code', code: codice, redirect_uri: RITORNO, code_verifier: VERIFICA, ...altro });
const rinnova = (r: string) => gettone({ grant_type: 'refresh_token', refresh_token: r });
async function codice(corpo?: Loose) {
  const { vai } = await (await approva(corpo)).json();
  return new URL(vai);
}
async function collega(corpo?: Loose): Promise<Loose> {
  return (await scambia((await codice(corpo)).searchParams.get('code')!)).json();
}
const chiedi = (metodo: string, params: Loose, accesso?: string) =>
  mcp.fetch(new Request(`${SITO}/mcp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', 'MCP-Protocol-Version': '2025-06-18', ...(accesso ? { Authorization: `Bearer ${accesso}` } : {}) },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: metodo, params })
  }));
/** La risposta può arrivare come JSON o come un solo evento SSE: il protocollo ammette entrambi. */
const leggi = async (r: Response): Promise<Loose> => { const x = await r.text(); return JSON.parse(x.startsWith('{') ? x : x.split('\n').find((l) => l.startsWith('data: {'))!.slice(6)); };
async function usa(accesso: string, name: string, args: Loose = {}): Promise<{ errore: boolean; testo: string; dati: any }> {
  const { result, error } = await leggi(await chiedi('tools/call', { name, arguments: args }, accesso));
  const testo = result?.content?.[0]?.text ?? JSON.stringify(error);
  return { errore: !!error || result.isError === true, testo, dati: testo.startsWith('{') ? JSON.parse(testo) : null };
}
const strumenti = async (accesso: string): Promise<string[]> => (await leggi(await chiedi('tools/list', {}, accesso))).result.tools.map((x: Loose) => x.name);

describe('collegamento con Claude: accesso', () => {
  it('gettoni: ognuno vale solo per il suo uso, scade e non si può alterare', async () => {
    const g = await cifra('accesso', { u: 'a' }, 60);
    expect(await decifra('accesso', g)).toMatchObject({ u: 'a' });
    expect(await decifra('rinnovo', g)).toBeNull();
    expect(await decifra('accesso', `${g.slice(0, -3)}AAA`)).toBeNull();
    expect(await decifra('accesso', await cifra('accesso', { u: 'a' }, -120))).toBeNull();
    expect(await decifra('accesso', undefined)).toBeNull();
  });

  it('ritorno: solo gli indirizzi dichiarati, porta libera solo in locale', () => {
    const c = { ritorni: [RITORNO, 'http://localhost/callback'] };
    expect(ritornoAmmesso(c, RITORNO)).toBe(true);
    expect(ritornoAmmesso(c, 'http://localhost:4567/callback')).toBe(true);
    for (const no of [`${RITORNO}/altro`, 'https://evil.example/callback', 'http://localhost:4567/altro', 'http://localhost.evil.example/callback', 'https://claude.ai.evil.example/api/mcp/auth_callback', 'javascript:alert(1)']) expect(ritornoAmmesso(c, no)).toBe(false);
  });

  it('senza chiave è spento; senza gettone dice dove collegarsi', async () => {
    const r = await chiedi('tools/list', {});
    expect(r.status).toBe(401);
    expect(r.headers.get('www-authenticate')).toContain(`resource_metadata="${SITO}/.well-known/oauth-protected-resource/mcp"`);
    vi.stubEnv('FERRO_MCP_KEY', 'corta');
    expect((await chiedi('tools/list', {})).status).toBe(503);
    expect((await approva()).status).toBe(503);
  });

  it('rifiuta altre applicazioni, altri siti, ritorni e richieste incomplete', async () => {
    expect((await approva({}, 'https://evil.example')).status).toBe(403);
    for (const r of [{ client_id: 'https://evil.example/oauth/x' }, { client_id: 'https://claude.ai/public/x' }, { redirect_uri: 'https://evil.example/' }, { code_challenge: '' }, { code_challenge_method: 'plain' }, { resource: 'https://evil.example/mcp' }]) {
      expect((await approva({ richiesta: { ...richiesta, ...r } })).status).toBe(400);
    }
    expect((await approva({ rinnovo: 'sbagliato' })).status).toBe(401);
    expect(chiamate.some((u) => u.includes('evil'))).toBe(false);
    expect(utente.assistants).toBeUndefined();
  });

  it('giro completo: torna a Claude con codice, state e iss; il codice vuole la prova PKCE', async () => {
    const vai = await codice();
    expect(vai.href.startsWith(`${RITORNO}?`)).toBe(true);
    expect(vai.searchParams.get('state')).toBe('xyz');
    expect(vai.searchParams.get('iss')).toBe(SITO);
    const c = vai.searchParams.get('code')!;
    expect((await scambia(c, { code_verifier: 'x'.repeat(50) })).status).toBe(400);
    expect((await scambia(c, { client_id: 'https://claude.ai/oauth/altro' })).status).toBe(400);
    const g = await (await scambia(c)).json();
    expect(g).toMatchObject({ token_type: 'Bearer', scope: 'ferro.lettura ferro.proposte' });
    // niente accesso Firebase leggibile nei gettoni o nel documento
    expect(JSON.stringify(g) + JSON.stringify(utente)).not.toMatch(/rinnovo-di-prova|id-di-prova/);
    expect((await usa(g.access_token, 'get_overview')).dati.program.title).toBe('Forza');
  });

  it('un codice usato due volte chiude il collegamento', async () => {
    const c = (await codice()).searchParams.get('code')!;
    const g = await (await scambia(c)).json();
    expect((await scambia(c)).status).toBe(400);
    expect((await chiedi('tools/list', {}, g.access_token)).status).toBe(401);
  });

  it('rinnovo a rotazione: il precedente vale ancora un minuto, poi il riuso chiude tutto', async () => {
    const g1 = await collega();
    const g2 = await (await rinnova(g1.refresh_token)).json();
    expect(g2.refresh_token).not.toBe(g1.refresh_token);
    expect((await rinnova(g1.refresh_token)).status).toBe(200);
    const id = Object.keys(utente.assistants)[0];
    utente.assistants[id].lastAt -= 120_000;
    expect((await rinnova(g1.refresh_token)).status).toBe(400);
    expect(utente.assistants).toEqual({});
    expect((await rinnova(g2.refresh_token)).status).toBe(400);
  });

  it('si scollega da Ferro, da Claude o perdendo l’accesso a Firebase', async () => {
    const a = await collega();
    utente.assistants = {};
    expect((await chiedi('tools/list', {}, a.access_token)).status).toBe(401);
    const b = await collega();
    expect((await oauth.fetch(new Request(`${SITO}/api/oauth/revoca`, { method: 'POST', body: new URLSearchParams({ token: b.refresh_token }) }))).status).toBe(200);
    expect(utente.assistants).toEqual({});
    const c = await collega();
    revocato = true;
    expect((await rinnova(c.refresh_token)).status).toBe(400);
  });
});

describe('collegamento con ChatGPT e Gemini', () => {
  const registra = (redirect_uris: unknown) =>
    oauth.fetch(new Request(`${SITO}/api/oauth/registra`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ client_name: 'Google', redirect_uris, token_endpoint_auth_method: 'client_secret_post' }) }));
  const google = (ambiente = '', via = 'r', nome = 'user_bound_custom-mcp-1234567890-ferroworkout_com') => `https://oauth-redirect${ambiente}.googleusercontent.com/${via}/${nome}`;
  const SEI = ['r', 'a'].flatMap((via) => ['-sandbox', '-test', ''].map((x) => google(x, via)));
  const giro = async (client_id: string, redirect_uri: string) => {
    const vai = await codice({ richiesta: { ...richiesta, client_id, redirect_uri, state: 's'.repeat(1400) } });
    expect(vai.href.startsWith(`${redirect_uri}?`)).toBe(true);
    expect(vai.searchParams.get('state')).toHaveLength(1400);
    return (await scambia(vai.searchParams.get('code')!, { client_id, redirect_uri })).json();
  };

  it('ChatGPT: si collega anche se la sua scheda non risponde, e solo al suo indirizzo', async () => {
    const id = 'https://chatgpt.com/oauth/client.json';
    const ritorno = 'https://chatgpt.com/connector_platform_oauth_redirect';
    expect((await (await registra([ritorno])).json()).client_id).toBe(id);
    const g = await giro(id, ritorno);
    await usa(g.access_token, 'propose_water', { date: '2026-12-20', ml: 500 });
    expect(Object.values(utente.proposals as Loose)[0]).toMatchObject({ by: 'ChatGPT' });
    expect((await approva({ richiesta: { ...richiesta, client_id: id } })).status).toBe(400);
    expect((await approva({ richiesta: { ...richiesta, client_id: 'https://chatgpt.com/oauth/altro/client.json', redirect_uri: ritorno } })).status).toBe(400);
  });

  it('Gemini: si registra con i sei indirizzi di Google e il gettone di rinnovo resta valido', async () => {
    const r = await registra(SEI);
    expect(r.status).toBe(201);
    const c = await r.json();
    expect(c).toMatchObject({ client_id: 'gemini', redirect_uris: SEI, token_endpoint_auth_method: 'none' });
    expect(c.client_secret).toBeUndefined();
    const g = await giro('gemini', google());
    const id = Object.keys(utente.assistants)[0];
    expect(utente.assistants[id]).toMatchObject({ name: 'Gemini', client: 'gemini' });
    for (let i = 0; i < 3; i++) {
      utente.assistants[id].lastAt -= 120_000;
      const nuovo = await gettone({ client_id: 'gemini', grant_type: 'refresh_token', refresh_token: g.refresh_token });
      expect(nuovo.status).toBe(200);
      expect(await strumenti((await nuovo.json()).access_token)).toContain('get_overview');
    }
    utente.assistants = {};
    expect((await gettone({ client_id: 'gemini', grant_type: 'refresh_token', refresh_token: g.refresh_token })).status).toBe(400);
  });

  it('rifiuta progetti Google di altri, altri siti e registrazioni miste', async () => {
    const no = [
      google('', 'r', 'progetto-di-altri'), google('', 'r', 'user_bound_custom-mcp-123-evil_example'), google('', 'r', 'user_bound_custom-mcp-123-evil-ferroworkout_com'),
      google('', 'r', 'user_bound_custom-mcp-123-ferroworkout_com/altro'), google('', 'x'), google('-altro'), `${google()}?x=1`, `${google()}#x`,
      google().replace('https', 'http'), google().replace('.com/', '.com.evil.example/'), 'http://localhost:1234/callback'
    ];
    for (const u of no) {
      expect((await registra([u])).status, u).toBe(400);
      expect((await approva({ richiesta: { ...richiesta, client_id: 'gemini', redirect_uri: u } })).status, u).toBe(400);
    }
    for (const u of [[...SEI, no[0]], [google(), RITORNO], [], 'x', undefined, [1]]) expect((await registra(u)).status).toBe(400);
    expect(utente.assistants).toBeUndefined();
  });

  it('la pagina di consenso sa chi riceve i dati', async () => {
    const chi = async (client_id: string, redirect_uri: string) => (await oauth.fetch(new Request(`${SITO}/api/oauth/cliente?${new URLSearchParams({ ...richiesta, client_id, redirect_uri })}`))).json();
    expect(await chi(CLIENTE, RITORNO)).toMatchObject({ nome: 'Claude', fornitore: 'Anthropic' });
    expect(await chi('https://chatgpt.com/oauth/client.json', 'https://chatgpt.com/connector_platform_oauth_redirect')).toMatchObject({ nome: 'ChatGPT', fornitore: 'OpenAI' });
    expect(await chi('gemini', google())).toMatchObject({ nome: 'Gemini', fornitore: 'Google', ritorno: 'oauth-redirect.googleusercontent.com' });
  });
});

describe('collegamento con Claude: strumenti', () => {
  it('senza permesso o senza consenso niente dati sulla salute, nemmeno dentro gli allenamenti', async () => {
    const { access_token: a } = await collega({ salute: false });
    const nomi = await strumenti(a);
    expect(nomi).toContain('propose_workout');
    for (const n of ['get_measurements', 'get_food_diary', 'get_diet_plan', 'propose_meal', 'propose_water', 'propose_measurement']) expect(nomi).not.toContain(n);
    const w = await usa(a, 'get_workouts', { from: '2026-12-01', to: '2026-12-31' });
    expect(w.dati.workouts[0]).toMatchObject({ title: 'Giorno A', exercises: [{ name: 'Panca piana', sets: ['60 kg × 8', '62.5 kg × 6'] }] });
    expect(w.testo).not.toMatch(/spalla|bpm/);
    expect((await usa(a, 'get_food_diary')).errore).toBe(true);

    const { access_token: b } = await collega();
    expect((await usa(b, 'get_workouts', { from: '2026-12-01', to: '2026-12-31' })).testo).toMatch(/spalla dolorante/);
    delete utente.consent;
    expect(await strumenti(b)).not.toContain('get_food_diary');
  });

  it('senza il permesso di preparare si può solo leggere', async () => {
    const { access_token: a } = await collega({ proposte: false });
    expect((await strumenti(a)).filter((n) => /propos/.test(n))).toEqual([]);
  });

  it('legge storico, scheda, misure, diario e archivi', async () => {
    const { access_token: a } = await collega();
    expect((await usa(a, 'get_exercise_history', { exercise: 'panca', from: '2026-01-01', to: '2026-12-31' })).dati).toMatchObject({ matched: ['Panca piana'], best_set: { set: '60 kg × 8', estimated_1rm_kg: 76 } });
    expect((await usa(a, 'get_exercise_history', { exercise: 'squat', from: '2026-01-01', to: '2026-12-31' })).dati.logged_exercises).toEqual(['Panca piana']);
    expect((await usa(a, 'get_program', { week: 2 })).dati).toMatchObject({ days: [{ id: 'g1', exercises: [{ prescription: '4X6' }] }] });
    expect((await usa(a, 'get_measurements', { from: '2026-12-01', to: '2026-12-31' })).dati.measurements).toEqual([{ date: '2026-12-20', weight_kg: 80 }]);
    expect((await usa(a, 'get_food_diary', { from: '2026-12-15', to: '2026-12-21' })).dati.days[0]).toMatchObject({ date: '2026-12-20', totals: { kcal: 380 } });
    expect((await usa(a, 'get_food_diary', { from: '2026-01-01', to: '2026-12-21' })).errore).toBe(true);
    expect((await usa(a, 'search_exercises', { query: 'bench press', equipment: 'barbell' })).dati.exercises.length).toBeGreaterThan(0);
    expect((await usa(a, 'search_foods', { query: 'pasta' })).dati.foods[0].per_100g.kcal).toBeGreaterThan(0);
  });

  it('quello che viene dal foglio del coach o da Google Health non esce mai', async () => {
    utente.program.source = { tab: 'SCHEDA' };
    const nuova = (id: string, extra: Loose) => ({ ...raccolte.sessions[0], id, ...extra });
    const nome = (n: string) => ({ sets: [{ exerciseName: n, weightKg: 50, reps: 5 }] });
    raccolte.sessions = [
      nuova('foglio', { fromSheet: true, sheetsSynced: false, ...nome('Segreto uno') }),
      nuova('foglio-vecchia', { sheetsSynced: true, ...nome('Segreto due') }),
      nuova('foglio-in-attesa', { sheetsSynced: false, ...nome('Segreto tre') }),
      nuova('bonus', { dayId: 'bonus', fromSheet: true, ...nome('Segreto quattro') }),
      nuova('mia', { fromSheet: false, sheetsSynced: true, healthSynced: true, healthLogId: 'users/me/1', ...nome('Squat mio') }),
      nuova('orologio', { dayId: 'orologio', sheetsSynced: false, healthSynced: true, healthLogId: 'hc', avgBpm: 133, ...nome('Corsa') })
    ];
    raccolte.measurements = [
      { id: 'a', date: '2026-12-20', weightKg: 81.1, source: 'Foglio' }, { id: 'b', date: '2026-12-20', weightKg: 82.2, sheetsSynced: true },
      { id: 'c', date: '2026-12-20', weightKg: 83.3, fromSheet: true }, { id: 'd', date: '2026-12-20', weightKg: 84.4, source: 'Google Health' },
      { id: 'e', date: '2026-12-20', weightKg: 85.5, fromSheet: false, sheetsSynced: true }
    ];
    const { access_token: a } = await collega();
    const da = { from: '2026-01-01', to: '2026-12-31' };
    const tutto = [await usa(a, 'get_overview'), await usa(a, 'get_program'), await usa(a, 'get_workouts', da), await usa(a, 'get_exercise_history', { exercise: 'segreto', ...da }), await usa(a, 'get_measurements', da)];
    expect(tutto.map((x) => x.testo).join()).not.toMatch(/Segreto|Forza|Luca|81\.1|82\.2|83\.3|84\.4/);
    expect(tutto[0].dati.program).toBeNull();
    expect(tutto[1].errore).toBe(true);
    expect(tutto[2].dati.workouts.map((w: Loose) => [w.id, w.avg_bpm])).toEqual([['mia', undefined], ['orologio', 133]]);
    expect(tutto[2].dati.not_shared).toMatch(/Google Sheet/);
    expect(tutto[4].dati.measurements).toEqual([{ date: '2026-12-20', weight_kg: 85.5 }]);
    expect((await usa(a, 'propose_workout', { date: '2026-12-20', title: 'x', program_day_id: 'g1', exercises: [{ name: 'Squat', sets: [{ reps: 5 }] }] })).errore).toBe(true);
  });

  it('le proposte non toccano i dati veri, si elencano e si ritirano', async () => {
    const { access_token: a } = await collega();
    const prima = structuredClone({ program: utente.program, water: utente.water });
    const r = await usa(a, 'propose_meal', { date: '2026-12-20', meal: 'cena', foods: [{ name: 'Riso', grams: 200, kcal: 260 }] });
    expect(r.dati).toMatchObject({ saved: false, status: 'waiting_for_confirmation' });
    expect(utente.proposals[r.dati.proposal_id]).toMatchObject({ kind: 'meal', by: 'Claude', data: { meal: 'cena' } });
    expect((await usa(a, 'propose_water', { date: '2026-12-20', ml: 500 })).errore).toBe(false);
    expect({ program: utente.program, water: utente.water }).toEqual(prima);
    expect((await usa(a, 'list_proposals')).dati.proposals).toHaveLength(2);
    expect((await usa(a, 'withdraw_proposal', { proposal_id: r.dati.proposal_id })).errore).toBe(false);
    expect((await usa(a, 'withdraw_proposal', { proposal_id: 'x.program' })).errore).toBe(true);
    expect(Object.keys(utente.proposals)).toHaveLength(1);
  });

  it('rifiuta valori sbagliati, date future e troppe proposte', async () => {
    const { access_token: a } = await collega();
    expect((await usa(a, 'propose_water', { date: '2026-02-30', ml: 500 })).errore).toBe(true);
    expect((await usa(a, 'propose_water', { date: '2099-01-01', ml: 500 })).errore).toBe(true);
    expect((await usa(a, 'propose_measurement', { date: '2026-12-20' })).errore).toBe(true);
    expect((await usa(a, 'propose_workout', { date: '2026-12-20', title: 'x', program_day_id: 'no', exercises: [{ name: 'Squat', sets: [{ reps: 5 }] }] })).errore).toBe(true);
    expect((await usa(a, 'propose_workout', { date: '2026-12-20', title: 'x', exercises: [{ name: 'Squat', sets: [{ weight_kg: 50 }] }] })).errore).toBe(true);
    expect((await usa(a, 'propose_program', { title: 'x', total_weeks: 4, days: [{ title: 'A', exercises: [{ name: 'Squat', prescription: '4x8', library_id: 'Inventato' }] }] })).testo).toMatch(/Inventato/);
    expect(utente.proposals).toBeUndefined();
    for (let i = 0; i < 20; i++) await usa(a, 'propose_water', { date: '2026-12-20', ml: 100 });
    expect((await usa(a, 'propose_water', { date: '2026-12-20', ml: 100 })).testo).toMatch(/20 proposals/);
  });
});

it('conti uguali a quelli dell’app', () => {
  for (const [kg, rip] of [[60, 8], [100, 1], [0, 10], [62.5, 5]]) expect(massimale(kg, rip)).toBeCloseTo(estimateOneRepMax(kg, rip), 1);
  expect(serie({ weightKg: 20, reps: 12, side: 'sx', drops: [{ weightKg: 15, reps: 8 }] })).toBe('20 kg × 12 (sx) + drop 15 kg × 8');
  expect(serie({ durationSec: 1500, distanceM: 5000 })).toBe('25 min, 5 km');
  expect(oggi('Europe/Rome', new Date('2026-12-27T23:30:00Z'))).toBe('2026-12-28');
  const v = { a: 1, b: 1.5, c: 'x', d: [true, null], e: { f: 'g' } };
  expect(leggiValore(scriviValore(v))).toEqual(v);
});

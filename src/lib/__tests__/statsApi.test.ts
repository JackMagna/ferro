import { SignJWT, createLocalJWKSet, exportJWK, generateKeyPair } from 'jose';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import contaApi from '../../../api/conta.js';
import { giornoRoma } from '../../../api/_lib/comune.js';

const PROGETTO = 'gen-lang-client-0984682805';
const PROPRIETARIO = 'uid-proprietario';
const SITO = 'https://ferroworkout.com';

type Comando = (string | number)[];
let comandi: Comando[][];
let redisRisponde: (c: Comando[]) => Response;
let github: () => Response;
let chiamateGithub: number;

const json = (corpo: unknown, status = 200) => new Response(JSON.stringify(corpo), { status });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-25T10:00:00Z'));
  vi.stubEnv('VERCEL_ENV', 'production');
  vi.stubEnv('KV_REST_API_URL', 'https://redis.example');
  vi.stubEnv('KV_REST_API_TOKEN', 'finto');
  vi.stubEnv('UPSTASH_REDIS_REST_URL', '');
  vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', '');
  vi.stubEnv('STATS_OWNER_UID', PROPRIETARIO);
  vi.stubEnv('VITE_FIREBASE_PROJECT_ID', '');
  comandi = [];
  chiamateGithub = 0;
  redisRisponde = (c) => json(c.map((x) => ({ result: x[0] === 'HGETALL' ? [] : 1 })));
  github = () => json([]);
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (url.startsWith('https://api.github.com/')) {
      chiamateGithub++;
      return github();
    }
    expect(url).toBe('https://redis.example/pipeline');
    const c = JSON.parse(String(init?.body)) as Comando[];
    comandi.push(c);
    return redisRisponde(c);
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

interface Invio { origine?: string | null; metodo?: string; agente?: string; url?: string }

const conta = (corpo: unknown, { origine = SITO, metodo = 'POST', agente = 'Mozilla/5.0 (iPhone)', url = `${SITO}/api/conta` }: Invio = {}) =>
  contaApi.fetch(
    new Request(url, {
      method: metodo,
      headers: { 'user-agent': agente, ...(origine ? { origin: origine } : {}) },
      body: metodo === 'POST' ? (typeof corpo === 'string' ? corpo : JSON.stringify(corpo)) : undefined
    })
  );

const VISITA = { e: 'visita', p: 'it' };
const APP = { e: 'app', p: 'ios-pwa', s: 1, m: 0, n: 1 };

describe('giorno di Roma', () => {
  it('cambia a mezzanotte italiana, non UTC', () => {
    expect(giornoRoma(new Date('2026-12-24T22:59:59Z'))).toBe('2026-12-24');
    expect(giornoRoma(new Date('2026-12-24T23:00:00Z'))).toBe('2026-12-25');
    expect(giornoRoma(new Date('2026-06-30T22:00:00Z'))).toBe('2026-07-01');
  });
});

describe('POST /api/conta', () => {
  it('conta una visita', async () => {
    const r = await conta(VISITA);
    expect(r.status).toBe(204);
    expect(r.headers.get('access-control-allow-origin')).toBe(SITO);
    expect(r.headers.get('vary')).toBe('Origin');
    expect(comandi).toEqual([[['HINCRBY', 'ferro:conta:production:2026-12', '25:visita:it', 1]]]);
  });

  it('conta l’app in un solo invio, solo i contatori a 1', async () => {
    expect((await conta(APP, { origine: 'https://localhost' })).status).toBe(204);
    expect(comandi.length).toBe(1);
    expect(comandi[0].map((c) => c[2])).toEqual(['25:g:ios-pwa', '25:s:ios-pwa', '25:n:ios-pwa']);
  });

  it('usa il mese e il giorno di Roma a cavallo del mese', async () => {
    vi.setSystemTime(new Date('2026-12-31T23:30:00Z'));
    await conta({ e: 'scarica', p: 'coach' });
    expect(comandi[0][0].slice(1, 3)).toEqual(['ferro:conta:production:2027-01', '01:scarica:coach']);
  });

  it('rifiuta ciò che non è valido senza toccare Redis', async () => {
    const sbagliati: unknown[] = [
      '', 'ciao', 'null', '[]', '1', {},
      { e: 'visita' },
      { e: 'visita', p: 'xx' },
      { e: 'visita', p: '__proto__' },
      { e: 'visita', p: ['it'] },
      { e: 'altro', p: 'it' },
      { e: 'visita', p: 'ios-pwa' },
      { ...VISITA, extra: 1 },
      '{"e":"visita","p":"it","__proto__":{}}',
      { ...APP, p: 'it' },
      { ...APP, s: true },
      { ...APP, m: '0' },
      { ...APP, n: 2 },
      { e: 'app', p: 'desktop', s: 0, m: 0 },
      JSON.stringify(VISITA) + ' '.repeat(200)
    ];
    for (const corpo of sbagliati) expect((await conta(corpo)).status, JSON.stringify(corpo)).toBe(400);
    expect(comandi).toEqual([]);
  });

  it('ammette solo le origini note', async () => {
    for (const origine of ['https://altro.example', 'null', null, 'http://ferroworkout.com']) {
      const r = await conta(VISITA, { origine });
      expect(r.status).toBe(403);
      expect(r.headers.get('access-control-allow-origin')).toBeNull();
    }
    for (const origine of ['https://www.ferroworkout.com', 'https://palestra-kohl.vercel.app']) {
      expect((await conta(VISITA, { origine })).status).toBe(204);
    }
  });

  it('fuori produzione ammette anche il proprio host', async () => {
    const stesso = { origine: 'https://prova.vercel.app', url: 'https://prova.vercel.app/api/conta' };
    expect((await conta(VISITA, stesso)).status).toBe(403);
    vi.stubEnv('VERCEL_ENV', 'preview');
    expect((await conta(VISITA, stesso)).status).toBe(204);
    expect(comandi[0][0][1]).toBe('ferro:conta:preview:2026-12');
  });

  it('risponde a OPTIONS e rifiuta gli altri metodi', async () => {
    const r = await conta(null, { metodo: 'OPTIONS' });
    expect(r.status).toBe(204);
    expect(r.headers.get('access-control-allow-methods')).toContain('POST');
    expect((await conta(null, { metodo: 'OPTIONS', origine: 'https://altro.example' })).status).toBe(403);
    expect((await conta(null, { metodo: 'GET' })).status).toBe(405);
  });

  it('ignora i robot ma non i telefoni Cubot', async () => {
    for (const agente of ['Googlebot/2.1', 'Chrome-Lighthouse', 'HeadlessChrome/140', 'Baiduspider']) {
      expect((await conta(VISITA, { agente })).status).toBe(204);
    }
    expect(comandi).toEqual([]);
    await conta(VISITA, { agente: 'Mozilla/5.0 (Linux; Android 14; CUBOT P80)' });
    expect(comandi.length).toBe(1);
  });

  it('503 se non è configurato o Redis fallisce', async () => {
    for (const risposta of [() => json([{ error: 'ERR' }]), () => json({}, 500), () => json([])]) {
      redisRisponde = risposta;
      expect((await conta(VISITA)).status).toBe(503);
    }
    redisRisponde = () => {
      throw new Error('rete');
    };
    expect((await conta(VISITA)).status).toBe(503);
    vi.stubEnv('KV_REST_API_TOKEN', '');
    expect((await conta(VISITA)).status).toBe(503);
  });

  it('se Redis risponde troppo tardi vale come contato, così il dispositivo non si conta due volte', async () => {
    redisRisponde = () => {
      throw new DOMException('tempo scaduto', 'TimeoutError');
    };
    expect((await conta(VISITA)).status).toBe(204);
  });

  it('accetta i nomi delle variabili di Upstash', async () => {
    vi.stubEnv('KV_REST_API_URL', '');
    vi.stubEnv('UPSTASH_REDIS_REST_URL', 'https://redis.example');
    vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', 'finto');
    expect((await conta(VISITA)).status).toBe(204);
  });
});

describe('GET /api/statistiche', () => {
  let chiavi: CryptoKeyPair;
  let false_: CryptoKeyPair;
  let jwks: ReturnType<typeof createLocalJWKSet>;
  // modulo ricaricato a ogni test: la cache di GitHub riparte vuota
  let gestisci: (r: Request, k: typeof jwks) => Promise<Response>;

  beforeAll(async () => {
    chiavi = await generateKeyPair('RS256');
    false_ = await generateKeyPair('RS256');
    jwks = createLocalJWKSet({ keys: [{ ...(await exportJWK(chiavi.publicKey)), kid: 'k1', alg: 'RS256' }] });
  });

  beforeEach(async () => {
    vi.resetModules();
    gestisci = (await import('../../../api/_lib/statistiche.js')).gestisciStatistiche;
  });

  const token = ({ sub = PROPRIETARIO, progetto = PROGETTO, scade = 3600, chiave = chiavi } = {}) => {
    const ora = Math.floor(Date.now() / 1000);
    return new SignJWT({})
      .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
      .setSubject(sub)
      .setIssuer(`https://securetoken.google.com/${progetto}`)
      .setAudience(progetto)
      .setIssuedAt(ora - 60)
      .setExpirationTime(ora + scade)
      .sign(chiave.privateKey);
  };

  const leggi = async (t?: string, metodo = 'GET') => {
    const r = await gestisci(new Request(`${SITO}/api/statistiche`, { method: metodo, headers: t ? { authorization: `Bearer ${t}` } : {} }), jwks);
    expect(r.headers.get('cache-control')).toBe('private, no-store');
    return { status: r.status, corpo: await r.json() };
  };

  it('401 senza token valido', async () => {
    const no = { status: 401, corpo: { errore: 'accesso' } };
    expect(await leggi()).toEqual(no);
    expect(await leggi('non-un-token')).toEqual(no);
    expect(await leggi(await token({ scade: -10 }))).toEqual(no);
    expect(await leggi(await token({ progetto: 'altro-progetto' }))).toEqual(no);
    expect(await leggi(await token({ chiave: false_ }))).toEqual(no);
    expect(await leggi(await token({ sub: '' }))).toEqual(no);
    expect(comandi).toEqual([]);
  });

  it('403 per un altro uid o se il proprietario non è impostato', async () => {
    expect(await leggi(await token({ sub: 'altro' }))).toEqual({ status: 403, corpo: { errore: 'riservata' } });
    vi.stubEnv('STATS_OWNER_UID', '');
    expect(await leggi(await token())).toEqual({ status: 403, corpo: { errore: 'proprietario-non-impostato' } });
    expect(comandi).toEqual([]);
  });

  it('405 con un altro metodo', async () => {
    expect((await leggi(await token(), 'POST')).status).toBe(405);
  });

  it('legge 13 mesi e raccoglie i giorni in ordine', async () => {
    redisRisponde = (c) =>
      json(
        c.map(([, chiave]) => ({
          result: String(chiave).endsWith('2026-12')
            ? ['24:visita:it', '3', '24:scarica:it', '1', '24:g:ios-pwa', '2', '02:n:desktop', '1', '24:visita:boh', '9']
            : String(chiave).endsWith('2025-12')
              ? ['31:s:android-app', '4']
              : []
        }))
      );
    const { status, corpo } = await leggi(await token());
    expect(status).toBe(200);
    expect(comandi.length).toBe(1);
    expect(comandi[0].length).toBe(13);
    expect(comandi[0][0]).toEqual(['HGETALL', 'ferro:conta:production:2025-12']);
    expect(comandi[0][12]).toEqual(['HGETALL', 'ferro:conta:production:2026-12']);
    expect(corpo.oggi).toBe('2026-12-25');
    expect(corpo.contatore).toBe('ok');
    const vuoto = { g: {}, s: {}, m: {}, n: {} };
    expect(corpo.giorni).toEqual([
      { giorno: '2025-12-31', visite: {}, scarichi: {}, app: { ...vuoto, s: { 'android-app': 4 } } },
      { giorno: '2026-12-02', visite: {}, scarichi: {}, app: { ...vuoto, n: { desktop: 1 } } },
      { giorno: '2026-12-24', visite: { it: 3 }, scarichi: { it: 1 }, app: { ...vuoto, g: { 'ios-pwa': 2 } } }
    ]);
  });

  it('dice se il contatore manca o non risponde', async () => {
    redisRisponde = (c) => json(c.map(() => ({ error: 'ERR' })));
    expect((await leggi(await token())).corpo).toMatchObject({ contatore: 'errore', giorni: [] });
    vi.stubEnv('KV_REST_API_URL', '');
    expect((await leggi(await token())).corpo).toMatchObject({ contatore: 'non-configurato', giorni: [] });
  });

  it('somma solo gli apk e tiene GitHub in memoria 10 minuti', async () => {
    github = () => json({}, 403);
    expect((await leggi(await token())).corpo.github).toBeNull();
    github = () =>
      json([
        { tag_name: 'v2.12.0', published_at: '2026-12-23T23:30:00Z', assets: [{ name: 'ferro.apk', download_count: 4 }, { name: 'a.apk', download_count: 1 }, { name: 'x.aab', download_count: 9 }] },
        { tag_name: 'v2.11.0', published_at: '2026-12-01T10:00:00Z', assets: [] }
      ]);
    const atteso = [{ versione: 'v2.12.0', data: '2026-12-24', scaricati: 5 }];
    expect((await leggi(await token())).corpo.github).toEqual(atteso);
    vi.setSystemTime(Date.now() + 9 * 60_000);
    expect((await leggi(await token())).corpo.github).toEqual(atteso);
    expect(chiamateGithub).toBe(2);
    vi.setSystemTime(Date.now() + 2 * 60_000);
    await leggi(await token());
    expect(chiamateGithub).toBe(3);
  });
});

it('chiavi di Google non raggiungibili: 503, non «accesso»', async () => {
  const richiesta = new Request('https://ferroworkout.com/api/statistiche', { headers: { Authorization: `Bearer ${btoa('{"alg":"RS256","kid":"x"}').replace(/=/g, '')}.e30.AAAA` } });
  const { gestisciStatistiche } = await import('../../../api/_lib/statistiche.js');
  const res = await gestisciStatistiche(richiesta, () => Promise.reject(new TypeError('fetch failed')));
  expect(res.status).toBe(503);
});

import { beforeEach, describe, expect, it } from 'vitest';
import {
  DAILY_LIMIT,
  MAX_MESSAGE,
  allowSend,
  buildReport,
  cleanStack,
  detectPlatform,
  errorLog,
  expiryFor,
  fingerprint,
  isNoise,
  logLocally,
  logText,
  reportId,
  reportsEnabled,
  scrub,
  setReportsEnabled
} from '../errorReport';

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  globalThis.localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
    clear: () => store.clear(),
    key: () => null,
    length: 0
  } as Storage;
});

describe('segnalazioni di errore: niente dati personali', () => {
  it('cancella email, token, identificativi lunghi e parametri degli indirizzi', () => {
    const out = scrub(
      'Utente mario.rossi+1@gmail.com token ya29.a0AfB_byC Bearer abc.def foglio 1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms ' +
        'uid Xy7kP2qLm9Rt4vW8zA1bC3dE5fG6 tel 3331234567 https://sheets.googleapis.com/v4/spreadsheets?key=AIzaSy123#x'
    );
    expect(out).not.toMatch(/mario|gmail|ya29\.a0|abc\.def|1BxiMVs|Xy7kP2|3331234567|AIzaSy|googleapis/);
    expect(out).toContain('[email]');
    expect(out).toContain('/v4/spreadsheets');
  });

  it('tiene i nomi delle funzioni e i percorsi dei file dell’app', () => {
    const stack = 'TypeError: x is undefined\n    at useCoachSheetWatchEffectHandler (https://palestra-kohl.vercel.app/app/assets/index-BkV3s9aZ.js:12:345)\n    at a (https://palestra-kohl.vercel.app/app/assets/index-BkV3s9aZ.js:1:2)';
    const s = cleanStack(stack);
    expect(s).toContain('useCoachSheetWatchEffectHandler (/app/assets/index-BkV3s9aZ.js:12:345)');
    expect(s).not.toContain('vercel.app');
  });

  it('accorcia stack e messaggi lunghi', () => {
    const stack = Array.from({ length: 40 }, (_, i) => `at f${i} (/app/a.js:${i}:1)`).join('\n');
    expect(cleanStack(stack).split('\n')).toHaveLength(8);
    const r = buildReport({ kind: 'error', message: 'x'.repeat(1000) }, '2.8.0', 'desktop');
    expect(r.message.length).toBeLessThanOrEqual(MAX_MESSAGE);
  });

  it('ignora gli errori di rete e delle estensioni', () => {
    expect(isNoise({ kind: 'promise', name: 'TypeError', message: 'Failed to fetch' })).toBe(true);
    expect(isNoise({ kind: 'error', message: 'Script error.' })).toBe(true);
    expect(isNoise({ kind: 'error', message: 'x', stack: 'at y (chrome-extension://abc/z.js:1:1)' })).toBe(true);
    expect(isNoise({ kind: 'react', name: 'TypeError', message: 'Cannot read properties of undefined' })).toBe(false);
  });
});

describe('raggruppamento', () => {
  const base = { kind: 'react' as const, name: 'TypeError', message: 'Cannot read properties of undefined (reading "sets") at 12', stack: 'TypeError\n at f (/app/assets/index.js:10:20)' };

  it('lo stesso errore con righe e numeri diversi ha la stessa impronta', () => {
    const a = buildReport(base, '2.8.0', 'ios-pwa');
    const b = buildReport({ ...base, message: base.message.replace('12', '99'), stack: 'TypeError\n at f (/app/assets/index.js:11:5)' }, '2.8.0', 'ios-pwa');
    expect(fingerprint(a)).toBe(fingerprint(b));
    expect(fingerprint(a)).not.toBe(fingerprint(buildReport({ ...base, message: 'altro' }, '2.8.0', 'ios-pwa')));
  });

  it('id del documento valido per le regole di Firestore', () => {
    const id = reportId(buildReport(base, 'v2.8.0', 'android-app'), '2026-12');
    expect(id).toMatch(/^202612_v2-8-0_android-app_[a-z0-9]+$/);
    expect(id.length).toBeLessThanOrEqual(100);
    expect(reportId(buildReport(base, '2.8.0 a1b2c3d', 'desktop'), '2026-12')).toMatch(/^[A-Za-z0-9_-]+$/);
  });

  it('scade dopo 6 mesi dall’inizio del mese', () => {
    expect(expiryFor('2026-12').toISOString()).toBe('2027-06-01T00:00:00.000Z');
  });
});

describe('limiti sul dispositivo', () => {
  it('lo stesso errore una volta al giorno, al massimo DAILY_LIMIT al giorno', () => {
    let s = allowSend({ day: '', sent: [] }, 'a', '2026-12-04')!;
    expect(s.sent).toEqual(['a']);
    expect(allowSend(s, 'a', '2026-12-04')).toBeNull();
    expect(allowSend(s, 'a', '2026-12-05')).not.toBeNull();
    for (let i = 1; i < DAILY_LIMIT; i++) s = allowSend(s, `e${i}`, '2026-12-04')!;
    expect(allowSend(s, 'nuovo', '2026-12-04')).toBeNull();
  });

  it('registro locale: niente ripetizioni consecutive, testo da copiare', () => {
    const r = buildReport({ kind: 'error', message: 'boom' }, '2.8.0', 'desktop');
    logLocally(r, '2026-12-04T10:00:00Z');
    logLocally(r, '2026-12-04T10:00:01Z');
    expect(errorLog()).toHaveLength(1);
    expect(logText(errorLog())).toBe('2026-12-04 10:00 · 2.8.0 · desktop · error\nboom');
  });

  it('invio acceso finché l’utente non lo spegne', () => {
    expect(reportsEnabled()).toBe(true);
    setReportsEnabled(false);
    expect(reportsEnabled()).toBe(false);
  });
});

describe('piattaforma', () => {
  it('cinque valori, senza modello né versione', () => {
    const iphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
    expect(detectPlatform(iphone, false, true)).toBe('ios-pwa');
    expect(detectPlatform(iphone, false, false)).toBe('ios-web');
    expect(detectPlatform('Mozilla/5.0 (Linux; Android 14; Pixel 8)', false, false)).toBe('android-web');
    expect(detectPlatform('Mozilla/5.0 (Linux; Android 14; Pixel 8)', true, false)).toBe('android-app');
    expect(detectPlatform('Mozilla/5.0 (Windows NT 10.0; Win64; x64)', false, false)).toBe('desktop');
  });
});

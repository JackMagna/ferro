import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

/** Esegue site/conta.js con window, document e navigator finti. */
const code = readFileSync(join(__dirname, '../../../site/conta.js'), 'utf8');

function run({ url = 'https://ferroworkout.com/', navigator = {}, window = {} }: { url?: string; navigator?: object; window?: object } = {}) {
  const fetch = vi.fn((_url: string, _init: { body: string }) => Promise.resolve());
  const listeners: Array<(e: { target: unknown }) => void> = [];
  const document = {
    addEventListener: (_type: string, fn: (e: { target: unknown }) => void) => listeners.push(fn)
  };
  const win: Record<string, any> = { navigator, location: new URL(url), fetch, ...window };
  new Function('window', 'document', code)(win, document);
  const click = (attr: string | null) => {
    const button = { getAttribute: (n: string) => (n === attr ? '' : null) };
    const inner = { getAttribute: () => null, parentNode: button };
    listeners.forEach((fn) => fn({ target: inner }));
  };
  const bodies = () => fetch.mock.calls.map((c) => JSON.parse(c[1].body));
  return { fetch, click, bodies };
}

describe('site/conta.js', () => {
  it.each([
    ['/', 'it'], ['/index.html', 'it'], ['/en/', 'en'], ['/es/', 'es'], ['/fr/', 'fr'], ['/de/', 'de'],
    ['/coach/', 'coach'], ['/scheda/', 'scheda'], ['/novita.html', 'novita'], ['/novita', 'novita']
  ])('%s conta come %s', (path, p) => {
    expect(run({ url: `https://ferroworkout.com${path}` }).bodies()).toEqual([{ e: 'visita', p }]);
  });

  it('conta i tocchi sui download, non gli altri, senza indirizzo nel messaggio', () => {
    const r = run({ url: 'https://ferroworkout.com/scheda/?id=segreto&tab=x' });
    r.click(null);
    r.click('data-download');
    r.click('data-apk');
    expect(r.bodies()).toEqual([{ e: 'visita', p: 'scheda' }, { e: 'scarica', p: 'scheda' }, { e: 'scarica', p: 'scheda' }]);
    expect(JSON.stringify(r.fetch.mock.calls)).not.toContain('segreto');
    expect(r.fetch.mock.calls[0]).toEqual(['/api/conta', expect.objectContaining({ keepalive: true, referrerPolicy: 'origin' })]);
  });

  it.each([
    ['robot', { navigator: { webdriver: true } }],
    ['Global Privacy Control', { navigator: { globalPrivacyControl: true } }],
    ['Do Not Track', { navigator: { doNotTrack: '1' } }],
    ['reindirizzamento', { window: { ferroAltrove: true } }],
    ['pagina non contata', { url: 'https://ferroworkout.com/privacypolicy.html' }]
  ])('non invia nulla: %s', (_name, options) => {
    const r = run(options);
    r.click('data-apk');
    expect(r.fetch).not.toHaveBeenCalled();
  });

  it('non conta due volte /scheda/ quando Android la riapre perché manca l’app, ma il click sì', () => {
    const r = run({ url: 'https://ferroworkout.com/scheda/?id=x&app=assente' });
    r.click('data-download');
    expect(r.bodies()).toEqual([{ e: 'scarica', p: 'scheda' }]);
  });

  it('rispetta «Non contarmi»', () => {
    vi.stubGlobal('localStorage', { getItem: (k: string) => (k === 'irontrack:usage-count' ? '"off"' : null) });
    const r = run();
    r.click('data-apk');
    vi.unstubAllGlobals();
    expect(r.fetch).not.toHaveBeenCalled();
  });

  it('un errore non si vede', () => {
    expect(() => run({ window: { fetch: () => { throw new Error('x'); } } })).not.toThrow();
  });
});

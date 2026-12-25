import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isoWeek, NOTICE_KEY, noticeAllows, planUsage, romeDay, setUsageEnabled, STATE_KEY, type UsageState } from '../usage';

const at = (iso: string) => new Date(iso);
const state = (giorno: string): UsageState => ({ giorno, settimana: isoWeek(giorno), mese: giorno.slice(0, 7) });
const flags = (from: string, now: string) => {
  const e = planUsage(state(from), 'desktop', at(now))!.event;
  return [e.s, e.m, e.n];
};

describe('conteggio delle aperture', () => {
  it('usa il giorno italiano, anche con l’ora legale', () => {
    expect(romeDay(at('2026-12-31T23:30:00Z'))).toBe('2027-01-01');
    expect(romeDay(at('2026-06-30T22:30:00Z'))).toBe('2026-07-01');
    expect(romeDay(at('2026-06-30T21:30:00Z'))).toBe('2026-06-30');
  });

  it('settimana ISO ai cambi d’anno', () => {
    expect(isoWeek('2026-12-27')).toBe('2026-W52');
    expect(isoWeek('2026-12-28')).toBe('2026-W53');
    expect(isoWeek('2027-01-03')).toBe('2026-W53');
    expect(isoWeek('2027-01-04')).toBe('2027-W01');
    expect(isoWeek('2024-12-30')).toBe('2025-W01');
  });

  it('primo invio: tutto nuovo', () => {
    expect(planUsage(null, 'ios-pwa', at('2026-12-25T10:00:00Z'))).toEqual({
      event: { e: 'app', p: 'ios-pwa', s: 1, m: 1, n: 1 },
      state: { giorno: '2026-12-25', settimana: '2026-W52', mese: '2026-12' }
    });
  });

  it('stesso giorno niente; poi giorno, settimana, mese e anno', () => {
    expect(planUsage(state('2026-12-25'), 'desktop', at('2026-12-25T20:00:00Z'))).toBeNull();
    expect(flags('2026-12-24', '2026-12-25T10:00:00Z')).toEqual([0, 0, 0]);
    expect(flags('2026-12-27', '2026-12-28T10:00:00Z')).toEqual([1, 0, 0]);
    expect(flags('2026-11-30', '2026-12-01T10:00:00Z')).toEqual([0, 1, 0]);
    expect(flags('2026-12-31', '2027-01-01T10:00:00Z')).toEqual([0, 1, 0]);
  });
});

describe('avviso a chi c’era già', () => {
  it('si conta solo dal giorno dopo l’avviso, e non come nuovi', () => {
    expect(noticeAllows(null, '2026-12-25')).toBe(false);
    expect(noticeAllows('da-avvisare', '2026-12-25')).toBe(false);
    expect(noticeAllows('2026-12-25', '2026-12-25')).toBe(false);
    expect(noticeAllows('2026-12-25', '2026-12-26')).toBe(true);
    expect(noticeAllows('nuovo', '2026-12-25')).toBe(true);
    expect(planUsage(null, 'desktop', at('2026-12-26T10:00:00Z'), true)!.event).toMatchObject({ s: 1, m: 1, n: 0 });
  });
});

describe('invio', () => {
  const store = new Map<string, string>();
  const fetch = vi.fn();
  const nav = { userAgent: 'Mozilla/5.0', doNotTrack: null as string | null };

  beforeEach(() => {
    store.clear();
    store.set(NOTICE_KEY, '"nuovo"');
    fetch.mockReset();
    nav.doNotTrack = null;
    vi.resetModules();
    vi.stubEnv('DEV', false);
    vi.stubEnv('VITE_FIREBASE_EMULATOR', '');
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) });
    vi.stubGlobal('navigator', nav);
    vi.stubGlobal('window', { matchMedia: () => ({ matches: false }) });
    vi.stubGlobal('fetch', fetch);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  const now = at('2026-12-25T10:00:00Z');

  it('se fallisce non salva e ritenta; se va bene salva e non ripete', async () => {
    const { sendUsage } = await import('../../services/usage');
    fetch.mockRejectedValueOnce(new Error('offline'));
    await sendUsage(now);
    fetch.mockResolvedValueOnce({ ok: false });
    await sendUsage(now);
    expect(store.has(STATE_KEY)).toBe(false);
    fetch.mockResolvedValue({ ok: true });
    await sendUsage(at('2026-12-25T10:30:00Z')); // il server ha risposto male: pausa di un'ora
    expect(fetch).toHaveBeenCalledTimes(2);
    await sendUsage(at('2026-12-25T11:00:00Z'));
    await sendUsage(at('2026-12-25T11:01:00Z'));
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(fetch.mock.calls[2][0]).toBe('/api/conta');
    expect(JSON.parse(fetch.mock.calls[2][1].body)).toEqual({ e: 'app', p: 'desktop', s: 1, m: 1, n: 1 });
    expect(JSON.parse(store.get(STATE_KEY)!).giorno).toBe('2026-12-25');
  });

  it('prima dell’avviso non parte niente', async () => {
    const { sendUsage } = await import('../../services/usage');
    fetch.mockResolvedValue({ ok: true });
    store.set(NOTICE_KEY, '"da-avvisare"');
    await sendUsage(now);
    store.set(NOTICE_KEY, '"2026-12-25"');
    await sendUsage(now);
    expect(fetch).not.toHaveBeenCalled();
    await sendUsage(at('2026-12-26T10:00:00Z'));
    expect(JSON.parse(fetch.mock.calls[0][1].body).n).toBe(0);
  });

  it('due chiamate insieme fanno un invio solo', async () => {
    const { sendUsage } = await import('../../services/usage');
    fetch.mockResolvedValue({ ok: true });
    await Promise.all([sendUsage(now), sendUsage(now)]);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('niente invii con la preferenza spenta o con Do Not Track', async () => {
    const { sendUsage } = await import('../../services/usage');
    setUsageEnabled(false);
    await sendUsage(now);
    setUsageEnabled(true);
    nav.doNotTrack = '1';
    await sendUsage(now);
    expect(fetch).not.toHaveBeenCalled();
  });
});

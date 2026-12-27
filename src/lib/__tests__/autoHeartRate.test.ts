import { describe, expect, it } from 'vitest';
import { heartRateIsComplete, heartRateRetryDelay, sessionsWithoutHeartRate } from '../autoHeartRate';

const MIN = 60_000;
const H = 60 * MIN;
const now = Date.parse('2026-12-27T12:00:00Z');
const session = (endedAgo: number, extra = {}) => ({ startedAt: now - endedAgo - H, endedAt: now - endedAgo, ...extra });

describe('battito importato da solo', () => {
  it('cerca solo gli allenamenti recenti ancora senza battito, dal più recente', () => {
    const fresh = session(10 * MIN);
    const yesterday = session(26 * H);
    const list = [
      yesterday, fresh,
      session(H, { avgBpm: 120 }),
      session(H, { importedFrom: 'strong' as const }),
      session(8 * 24 * H),
      { startedAt: now - 2 * MIN, endedAt: now - MIN } // troppo breve
    ];
    expect(sessionsWithoutHeartRate(list, now)).toEqual([fresh, yesterday]);
  });

  it('riprova spesso il primo giorno, poi ogni 6 ore', () => {
    expect(heartRateRetryDelay(session(H), now)).toBe(5 * MIN);
    expect(heartRateRetryDelay(session(30 * H), now)).toBe(6 * H);
  });

  it('non salva una media fatta solo sulla prima parte dell\'allenamento', () => {
    const s = session(10 * MIN);
    const hr = (last?: number) => ({ avg: 110, max: 140, last });
    expect(heartRateIsComplete(s, hr(s.endedAt - 30 * MIN), now)).toBe(false);
    expect(heartRateIsComplete(s, hr(s.endedAt - MIN), now)).toBe(true);
    expect(heartRateIsComplete(s, hr(undefined), now)).toBe(true);
    // il giorno dopo si accetta quello che c'è: l'orologio può essere stato tolto prima
    const old = session(13 * H);
    expect(heartRateIsComplete(old, hr(old.endedAt - 30 * MIN), now)).toBe(true);
  });
});

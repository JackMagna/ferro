import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { WorkoutSession } from '../../types';

// Come i plugin di Capacitor sul telefono: un Proxy che risponde a qualsiasi nome, anche «then».
const calls = vi.hoisted(() => [] as string[]);
const beats = vi.hoisted(() => ({ list: [] as { value: number; startDate: string }[] }));
vi.mock('@capacitor/core', async (original) => ({
  ...(await original<typeof import('@capacitor/core')>()),
  Capacitor: { isNativePlatform: () => true, getPlatform: () => 'android' }
}));
vi.mock('@capgo/capacitor-health', () => {
  const methods: Record<string, (o?: { dataType?: string; limit?: number }) => unknown> = {
    openHealthConnectSettings: () => undefined,
    // su Android 11 senza Health Connect il plugin risponde così, in inglese
    isAvailable: () => ({ available: false, reason: 'Health Connect needs an update.' }),
    saveSample: () => undefined,
    // come il plugin vero: dal più recente, tagliati a `limit` (0 = tutti)
    readSamples: (o) => o?.dataType === 'heartRate'
      ? { samples: o.limit ? [...beats.list].reverse().slice(0, o.limit) : [...beats.list].reverse() }
      : ({ samples: [{ value: 80, startDate: '2026-12-26T10:00:00Z' }] }),
    queryAggregated: () => ({ samples: [{ value: 312.4 }] })
  };
  const Health = new Proxy({}, {
    get: (_t, name) => async (o?: object) => {
      calls.push(String(name));
      if (!methods[String(name)]) throw new Error(`"Health.${String(name)}()" is not implemented on android`);
      return methods[String(name)](o);
    }
  });
  return { Health };
});

import { connectHealthConnect, openHealthConnectSettings, readActiveCalories, readBody, readHeartRate, writeWater } from '../../services/healthConnect';

describe('plugin Health Connect', () => {
  beforeEach(() => { calls.length = 0; });

  it('le chiamate arrivano al plugin e finiscono, senza passare da Health.then()', async () => {
    await openHealthConnectSettings();
    await writeWater(250);
    expect(await readActiveCalories('2026-12-26')).toBe(312);
    expect((await readBody())[0].weightKg).toBe(80);
    expect(calls).toContain('saveSample');
    expect(calls).not.toContain('then');
  }, 3000);

  it('il battito medio usa tutto l\'allenamento, anche con un valore al secondo per un\'ora', async () => {
    const startedAt = Date.parse('2026-12-27T17:00:00Z');
    // prima mezz'ora a 100, seconda a 140
    beats.list = Array.from({ length: 3600 }, (_, i) => ({ value: i < 1800 ? 100 : 140, startDate: new Date(startedAt + i * 1000).toISOString() }));
    const hr = await readHeartRate({ startedAt, endedAt: startedAt + 3_600_000 } as WorkoutSession);
    expect(hr).toEqual({ avg: 120, max: 140, last: startedAt + 3_599_000 });
  });

  it('senza Health Connect spiega cosa fare, nella lingua dell\'app', async () => {
    await expect(connectHealthConnect()).rejects.toThrow('Installalo o aggiornalo dal Play Store');
    expect(calls).not.toContain('requestAuthorization');
  });
});

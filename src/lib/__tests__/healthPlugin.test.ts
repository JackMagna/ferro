import { beforeEach, describe, expect, it, vi } from 'vitest';

// Come i plugin di Capacitor sul telefono: un Proxy che risponde a qualsiasi nome, anche «then».
const calls = vi.hoisted(() => [] as string[]);
vi.mock('@capgo/capacitor-health', () => {
  const methods: Record<string, () => unknown> = {
    openHealthConnectSettings: () => undefined,
    saveSample: () => undefined,
    readSamples: () => ({ samples: [{ value: 80, startDate: '2026-12-26T10:00:00Z' }] }),
    queryAggregated: () => ({ samples: [{ value: 312.4 }] })
  };
  const Health = new Proxy({}, {
    get: (_t, name) => async () => {
      calls.push(String(name));
      if (!methods[String(name)]) throw new Error(`"Health.${String(name)}()" is not implemented on android`);
      return methods[String(name)]();
    }
  });
  return { Health };
});

import { openHealthConnectSettings, readActiveCalories, readBody, writeWater } from '../../services/healthConnect';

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
});

import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { countFrames } from '../countUp';
import { countSteps, hapticDuration, hapticSteps, webPattern, type HapticName } from '../haptics';
import { SPRINGS, pressScale, springAt, springDuration, springEasing } from '../motion';

const NAMES: HapticName[] = ['tick', 'step', 'limit', 'on', 'off', 'setDone', 'record', 'countdown', 'restOver', 'phaseWork', 'phaseRest', 'blockOver', 'beat', 'badge'];

describe('vibrazioni', () => {
  it.each(NAMES)('%s: colpi e pause alternati, forza e durata valide', (name) => {
    for (const level of [0, 0.5, 1]) {
      const steps = hapticSteps(name, level);
      expect(steps.length % 2).toBe(1); // comincia e finisce con un colpo
      steps.forEach(([ms, amp], i) => {
        expect(Number.isInteger(ms) && ms > 0).toBe(true);
        if (i % 2) expect(amp).toBe(0);
        else expect(Number.isInteger(amp) && amp > 0 && amp <= 255).toBe(true);
      });
    }
  });
  it('gli scatti restano brevi e crescono di forza', () => {
    expect(hapticDuration(hapticSteps('tick', 1))).toBeLessThanOrEqual(15);
    expect(hapticSteps('tick', 1)[0][1]).toBeGreaterThan(hapticSteps('tick', 0)[0][1]);
    expect(hapticSteps('tick', 9)).toEqual(hapticSteps('tick', 1));
  });
  it('i passi ripetuti si accorciano e diventano più netti', () => {
    const [slow, fast] = [hapticSteps('step', 0)[0], hapticSteps('step', 1)[0]];
    expect(fast[0]).toBeLessThan(slow[0]);
    expect(fast[1]).toBeGreaterThan(slow[1]);
  });
  it('per il browser restano solo le durate', () => {
    expect(webPattern(hapticSteps('restOver'))).toEqual([300, 150, 300]);
  });
  it('il manifest Android chiede il permesso: senza, il telefono non vibra', () => {
    expect(readFileSync('scripts/patch-android.mjs', 'utf8')).toContain('android.permission.VIBRATE');
    expect(existsSync('native/android/app/src/main/java/it/irontrack/app/haptics/FerroHapticsPlugin.java')).toBe(true);
  });
});

describe('molle', () => {
  it('partono da 0, superano appena l’arrivo e si fermano', () => {
    for (const s of Object.values(SPRINGS)) {
      const end = springDuration(s) / 1000;
      expect(springAt(s, 0)).toBeCloseTo(0);
      expect(Math.abs(springAt(s, end) - 1)).toBeLessThan(0.003);
      const max = Math.max(...Array.from({ length: 200 }, (_, i) => springAt(s, (end * i) / 200)));
      expect(max).toBeGreaterThan(1.01);
      expect(max).toBeLessThan(1.12);
      expect(end).toBeLessThan(0.6);
    }
  });
  it('diventano una curva CSS che comincia a 0 e finisce a 1', () => {
    expect(springEasing(SPRINGS.fast)).toMatch(/^linear\(0, .* 1\)$/);
  });
  it('i pulsanti larghi si schiacciano meno di quelli piccoli', () => {
    expect(pressScale(56)).toBeCloseTo(0.9, 1);
    expect(pressScale(360)).toBeGreaterThan(0.98);
  });
});

describe('numeri che contano', () => {
  it('un passo solo non conta', () => {
    expect(countFrames(50, 52.5, 2.5)).toEqual([]);
    expect(countFrames(50, 50, 2.5)).toEqual([]);
  });
  it.each([[60, 70, 2.5], [70, 60, 2.5], [0, 100, 25], [3, 0, 1], [0, 500, 1], [61.25, 66.25, 0.5]])('da %d a %d passo %d', (from, to, step) => {
    const f = countFrames(from, to, step);
    expect(f[0].at).toBe(0);
    expect(f.at(-1)!.value).toBe(to);
    expect(f.length).toBeLessThanOrEqual(10);
    f.slice(1).forEach((x, i) => {
      expect(x.at).toBeGreaterThan(f[i].at);
      expect(Math.sign(x.value - f[i].value)).toBe(Math.sign(to - from));
    });
    // rallenta: l'ultima attesa è la più lunga
    if (f.length > 2) expect(f.at(-1)!.at - f.at(-2)!.at).toBeGreaterThanOrEqual(f[1].at - f[0].at);
    const steps = countSteps(f.map((x) => x.at));
    expect(steps.length).toBe(f.length * 2 - 1);
    expect(hapticDuration(steps)).toBeLessThan(450);
    steps.forEach(([ms, amp], i) => { expect(ms).toBeGreaterThan(0); expect(amp > 0).toBe(i % 2 === 0); });
  });
});

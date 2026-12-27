import { describe, expect, it } from 'vitest';
import { closeTop, pushBack } from '../backStack';

describe('tasto Indietro', () => {
  it('chiude un pannello alla volta, dall’ultimo aperto', () => {
    const closed: string[] = [];
    const removeA = pushBack(() => { closed.push('a'); removeA(); });
    const removeB = pushBack(() => { closed.push('b'); removeB(); });
    expect(closeTop()).toBe(true);
    expect(closed).toEqual(['b']);
    expect(closeTop()).toBe(true);
    expect(closed).toEqual(['b', 'a']);
    expect(closeTop()).toBe(false);
  });
  it('un pannello chiuso in altro modo esce dalla lista', () => {
    const remove = pushBack(() => { throw new Error('già chiuso'); });
    remove();
    remove();
    expect(closeTop()).toBe(false);
  });
});

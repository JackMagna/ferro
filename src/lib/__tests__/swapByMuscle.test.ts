import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { bodyToLibrary, type LibraryExercise } from '../exerciseLibrary';
import type { GuideBook } from '../exerciseGuides';
import { sameMuscle, withGuides } from '../swapByMuscle';

const library = JSON.parse(readFileSync('public/data/exercises.json', 'utf8')) as LibraryExercise[];
const guides = (JSON.parse(readFileSync('src/data/guides/it.json', 'utf8')) as GuideBook).guides;

describe('sostituzione per muscolo', () => {
  it('le zone della figura diventano muscoli della libreria', () => {
    expect(bodyToLibrary('chest')).toEqual(['chest']);
    expect(bodyToLibrary('upper-back')).toEqual(['lats', 'middle back']);
    expect(bodyToLibrary('left-soleus')).toEqual(['calves']);
    expect(bodyToLibrary('head')).toEqual([]);
  });
  it('propone prima gli esercizi della scheda, poi quelli con la guida, senza ripetizioni', () => {
    const own = [{ id: 'b1', name: 'Hack squat', hint: 'Giorno B' }];
    const list = sameMuscle(withGuides(own, guides, library, [{ name: 'Pressa 45°', libraryId: 'Leg_Press' }], true), ['quadriceps'], library);
    expect(list[0]).toEqual(own[0]);
    expect(list.length).toBeGreaterThan(8);
    expect(list.filter((o) => o.name.toLowerCase() === 'hack squat')).toHaveLength(1);
    expect(list.some((o) => o.name.toLowerCase() === 'leg press')).toBe(false);
  });
  it('fuori dall’italiano usa i nomi della libreria', () => {
    const names = new Set(library.map((e) => e.name));
    expect(withGuides([], guides, library, [], false).every((o) => names.has(o.name))).toBe(true);
  });
});

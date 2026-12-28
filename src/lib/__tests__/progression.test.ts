import { describe, expect, it } from 'vitest';
import type { ProgramExercise, SetEntry, WorkoutSession } from '../../types';
import { proposeLoad } from '../progression';

const NOW = Date.UTC(2026, 11, 28);
const ex = (over: Partial<ProgramExercise> = {}): ProgramExercise => ({
  id: 'e1', name: 'Pressa 45°', sectionType: 'progressione', restTimeSec: 120, weeks: { 1: '3X10', 2: '3X10', 3: '3X10' }, ...over
});
const seduta = (daysAgo: number, week: number, sets: [number, number][], over: Partial<SetEntry> = {}): WorkoutSession => ({
  id: `s${daysAgo}`, date: '2026-12-01', startedAt: NOW - daysAgo * 86_400_000, endedAt: 0, dayId: 'a', dayTitle: 'A', weekNumber: week, durationMinutes: 60, totalVolumeKg: 0,
  sets: sets.map(([weightKg, reps], setIndex) => ({ exerciseId: 'e1', exerciseName: 'Pressa 45°', setIndex, weightKg, reps, ...over }))
});
const tre = (kg: number, ...r: number[]) => r.map((x) => [kg, x] as [number, number]);
const prova = (e: ProgramExercise, week: number, s: WorkoutSession[], step = 2.5) => proposeLoad(e, week, s, step, NOW);

describe('proposta di carico', () => {
  it('tutte le ripetizioni fatte: un passo in più', () => {
    expect(prova(ex(), 2, [seduta(7, 1, tre(60, 10, 10, 10))])).toEqual({ kind: 'su', why: 'completato', from: [60, 60, 60], to: [62.5, 62.5, 62.5] });
  });
  it('mantiene la forma della piramide', () => {
    expect(prova(ex(), 2, [seduta(7, 1, [[50, 10], [60, 10], [70, 10]])])?.to).toEqual([52.5, 62.5, 72.5]);
  });
  it('una ripetizione mancata o una serie in meno: nessuna proposta', () => {
    expect(prova(ex(), 2, [seduta(7, 1, tre(60, 10, 10, 9))])).toBeNull();
    expect(prova(ex(), 2, [seduta(7, 1, tre(60, 10, 10))])).toBeNull();
  });
  it('mancate due volte di fila con lo stesso carico: circa il 10% in meno', () => {
    expect(prova(ex(), 3, [seduta(7, 2, tre(60, 10, 8, 7)), seduta(14, 1, tre(60, 10, 9, 8))])).toMatchObject({ kind: 'giu', to: [55, 55, 55] });
    expect(prova(ex(), 3, [seduta(7, 2, tre(60, 10, 8, 7)), seduta(14, 1, tre(57.5, 10, 9, 8))])).toBeNull();
  });
  it('forbice 8-10: si alza solo in cima, si manca solo sotto il minimo', () => {
    const e = ex({ weeks: { 1: '3X8-10', 2: '3X8-10' } });
    expect(prova(e, 2, [seduta(7, 1, tre(60, 10, 10, 9))])).toBeNull();
    expect(prova(e, 2, [seduta(7, 1, tre(60, 10, 10, 10))])?.kind).toBe('su');
  });
  it('comanda il coach: carico, percentuale e cedimento non si toccano', () => {
    const s = [seduta(7, 1, tre(60, 10, 10, 10))];
    expect(prova(ex({ coachLoads: { 2: '65' } }), 2, s)).toBeNull();
    expect(prova(ex({ weeks: { 1: '3X10', 2: '3X10 @75%' } }), 2, s)).toBeNull();
    expect(prova(ex({ weeks: { 1: '3X10', 2: '4xMAX' } }), 2, s)).toBeNull();
    expect(prova(ex({ sectionType: 'cedimento' }), 2, s)).toBeNull();
  });
  it('«AUMENTO PESO» nella scheda: propone il passo anche senza tutte le serie', () => {
    expect(prova(ex({ weeks: { 1: '4X10', 2: '3X8 AUMENTO PESO' } }), 2, [seduta(7, 1, tre(60, 10, 10, 10))])).toMatchObject({ kind: 'su', why: 'coach' });
  });
  it('più ripetizioni della volta scorsa: il carico resta', () => {
    expect(prova(ex({ weeks: { 1: '3X8', 2: '3X10' } }), 2, [seduta(7, 1, tre(60, 8, 8, 8))])).toBeNull();
  });
  it('passo grande su un carico piccolo: prima due ripetizioni in più', () => {
    expect(prova(ex(), 2, [seduta(7, 1, tre(8, 10, 10, 10))])).toBeNull();
    expect(prova(ex(), 2, [seduta(7, 1, tre(8, 12, 12, 12))])?.to).toEqual([10.5, 10.5, 10.5]);
  });
  it('dopo più di quattro settimane, a corpo libero e con sedute importate: niente', () => {
    expect(prova(ex(), 2, [seduta(30, 1, tre(60, 10, 10, 10))])).toBeNull();
    expect(prova(ex(), 2, [seduta(7, 1, tre(0, 10, 10, 10))])).toBeNull();
    expect(prova(ex(), 2, [{ ...seduta(7, 1, tre(60, 10, 10, 10)), importedFrom: 'hevy' }])).toBeNull();
  });
  it('per lato: conta il lato più debole', () => {
    const s = seduta(7, 1, []);
    s.sets = [0, 1, 2].flatMap((setIndex) => (['sx', 'dx'] as const).map((side) => ({ exerciseId: 'e1', exerciseName: 'x', setIndex, side, weightKg: 30, reps: side === 'dx' && setIndex === 2 ? 9 : 10 })));
    expect(prova(ex(), 2, [s])).toBeNull();
    s.sets.forEach((x) => { x.reps = 10; });
    expect(prova(ex(), 2, [s])?.to).toEqual([32.5, 32.5, 32.5]);
  });
});

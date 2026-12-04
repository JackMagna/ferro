import { describe, expect, it } from 'vitest';
import { athleteLoads, describeLoad, plannedWeights } from '../load';
import { describePrescription, parsePrescription } from '../prescription';
import { parseCoachSheet } from '../coachSheet';
import { buildDraft, sheetLoadsFor } from '../../components/workout/draft';
import { normalizeProgram } from '../../services/normalize';
import type { ProgramDay, WorkoutSession } from '../../types';
import { COACH_B } from './sheetFormats';

/**
 * Carichi scritti come si trovano nelle schede vere (coach italiani, fogli inglesi, app come Liftosaur):
 * «3x10 40kg», «60/65/70 kg», «3x10x40», «@ 40», «manubri da 12», «12,5 kg per lato», «+10 kg», «100 lb»…
 */
const LOADS: { text: string; reps: number[]; load: Record<string, unknown> }[] = [
  { text: '3x10 40kg', reps: [10, 10, 10], load: { kg: [40] } },
  { text: '3X10 40 KG', reps: [10, 10, 10], load: { kg: [40] } },
  { text: '4x8 (50 kg)', reps: [8, 8, 8, 8], load: { kg: [50] } },
  { text: '3x10 12,5 kg', reps: [10, 10, 10], load: { kg: [12.5] } },
  { text: '3x10 12.5kg', reps: [10, 10, 10], load: { kg: [12.5] } },
  { text: '40 kg 3x10', reps: [10, 10, 10], load: { kg: [40] } },
  { text: '4x8 60/65/70/75 kg', reps: [8, 8, 8, 8], load: { kg: [60, 65, 70, 75] } },
  { text: '4x8 60kg/65kg/70kg/75kg', reps: [8, 8, 8, 8], load: { kg: [60, 65, 70, 75] } },
  { text: '3x10 60-65-70 kg', reps: [10, 10, 10], load: { kg: [60, 65, 70] } },
  { text: '3x10 20-24 kg', reps: [10, 10, 10], load: { kg: [20], kgMax: 24 } },
  { text: '3x10x40', reps: [10, 10, 10], load: { kg: [40] } },
  { text: '4x8-10x60', reps: [8, 8, 8, 8], load: { kg: [60] } },
  { text: '3x10 @ 40', reps: [10, 10, 10], load: { kg: [40] } },
  { text: '3x10 kg 40', reps: [10, 10, 10], load: { kg: [40] } },
  { text: '4x8 carico 40', reps: [8, 8, 8, 8], load: { kg: [40] } },
  { text: '4x8 con 40', reps: [8, 8, 8, 8], load: { kg: [40] } },
  { text: '3 serie da 10 con 20 kg', reps: [10, 10, 10], load: { kg: [20] } },
  { text: '3x10 manubri da 12', reps: [10, 10, 10], load: { kg: [12], perSide: true } },
  { text: '3x10 12,5 kg per lato', reps: [10, 10, 10], load: { kg: [12.5], perSide: true } },
  { text: '3x10 kb da 16', reps: [10, 10, 10], load: { kg: [16] } },
  { text: '3x10 100 lb', reps: [10, 10, 10], load: { kg: [45.5], fromLb: true } },
  { text: '3x8 zavorra 10', reps: [8, 8, 8], load: { kg: [10], bodyweight: true } },
  { text: '3x8 corpo libero +10 kg', reps: [8, 8, 8], load: { kg: [10], bodyweight: true } },
  { text: '3x12 a corpo libero', reps: [12, 12, 12], load: { bodyweight: true } },
  { text: '3x10 BW', reps: [10, 10, 10], load: { bodyweight: true } },
  { text: '3x8 +10 kg', reps: [8, 8, 8], load: { addKg: 10 } },
  { text: '3x10 +2,5', reps: [10, 10, 10], load: { addKg: 2.5 } },
  { text: '3x10 aumenta di 2,5 kg', reps: [10, 10, 10], load: { addKg: 2.5 } },
  { text: '3x10 scala 5 kg', reps: [10, 10, 10], load: { addKg: -5 } },
  { text: '3x10 piastra 7', reps: [10, 10, 10], load: { machine: 7 } },
  { text: '3x10 livello 8', reps: [10, 10, 10], load: { machine: 8 } },
  { text: '5x5 100kg RPE 8', reps: [5, 5, 5, 5, 5], load: { kg: [100] } },
  { text: '4x10 tempo 3-1-1-0 30kg', reps: [10, 10, 10, 10], load: { kg: [30] } }
];

describe('carichi scritti dal coach nella prescrizione', () => {
  for (const c of LOADS) {
    it(`«${c.text}»`, () => {
      const p = parsePrescription(c.text);
      expect(p.understood).toBe(true);
      expect(p.reps).toEqual(c.reps);
      expect(p.load).toEqual(c.load);
    });
  }
  it('«10-12 kg» è un carico, non due serie da 10 e 1 ripetizione', () => {
    const p = parsePrescription('10-12kg');
    expect(p.load).toEqual({ kg: [10], kgMax: 12 });
    expect(p.understood).toBe(false);
  });
  it('le serie restano serie: «4x6+6», «2x15 + 1xMAX», «3x10kg», «3x8 a 2 minuti»', () => {
    expect(parsePrescription('4x6+6')).toMatchObject({ reps: [6, 6, 6, 6], perSide: true });
    expect(parsePrescription('4x6+6').load).toBeUndefined();
    expect(parsePrescription('2x15 + 1xMAX').reps).toEqual([15, 15, 12]);
    expect(parsePrescription('3x10kg')).toMatchObject({ reps: [10, 10, 10] });
    expect(parsePrescription('3x8 a 2 minuti').reps).toEqual([8, 8, 8]);
  });
  it('con «@» fino a 10 è l\'RPE, con «%» il massimale', () => {
    expect(parsePrescription('3x10 @8')).toMatchObject({ rpe: 8 });
    expect(parsePrescription('3x10 @8').load).toBeUndefined();
    expect(parsePrescription('5x5 @80%')).toMatchObject({ percent: 80 });
    expect(parsePrescription('5x5 @80%').load).toBeUndefined();
  });
  it('«aumenta di 2,5 kg» vale anche come aumento del carico', () => {
    expect(parsePrescription('3x10 aumenta di 2,5 kg').increaseWeight).toBe(true);
    expect(parsePrescription('3X8 AUMENTO PESO')).toMatchObject({ increaseWeight: true, reps: [8, 8, 8] });
  });
  it('il testo per l\'atleta mostra il carico', () => {
    expect(describePrescription('3x10 40kg')).toBe('3 × 10 40 kg');
    expect(describePrescription('5x5 100kg RPE 8')).toBe('5 × 5 100 kg · RPE 8');
    expect(describePrescription('3x10 manubri da 12')).toBe('3 × 10 12 kg per lato');
    expect(describeLoad({ kg: [10], bodyweight: true })).toBe('corpo libero + 10 kg');
    expect(describeLoad({ addKg: -5 })).toBe('−5 kg');
  });
});

describe('carichi scritti a mano dall\'atleta', () => {
  it('legge il carico prima delle ripetizioni fatte', () => {
    expect(athleteLoads('75. 7-6')).toEqual([75]);
    expect(athleteLoads('72. \n7-6')).toEqual([72]);
    expect(athleteLoads('30 \n6-5')).toEqual([30]);
    expect(athleteLoads('40/42,5')).toEqual([40, 42.5]);
    expect(athleteLoads('16/18 all. 11-9')).toEqual([16, 18]);
    expect(athleteLoads('20 face pull. 7-7')).toEqual([20]);
    expect(athleteLoads('12sed. 10-10')).toEqual([12]);
    expect(athleteLoads('40 kg')).toEqual([40]);
    expect(athleteLoads('100 lb')).toEqual([45.5]);
    expect(athleteLoads('3X10 · 40/42,5 kg')).toEqual([40, 42.5]);
  });
  it('le ripetizioni e le prescrizioni non sono carichi', () => {
    for (const t of ['9-7', '10 - 8 - 6', '11/10/8...', '12/8/7....', '15-10-7...', '15/14/12 rip', '3x10', '4xMAX', '', '3X10 · 15/14/12 rip']) {
      expect(athleteLoads(t)).toBeNull();
    }
  });
});

describe('carichi del foglio nella scheda', () => {
  const { program } = parseCoachSheet(COACH_B, 'Prova');
  const ex = (name: string) => program.days.flatMap((d) => d.exercises).find((e) => e.name.toLowerCase().startsWith(name))!;
  it('tiene i carichi scritti dall\'atleta per settimana', () => {
    expect(ex('distensioni').sheetLoads).toEqual({ 1: [72], 2: [62], 3: [62], 4: [68], 5: [68], 6: [68], 7: [58], 8: [58] });
    expect(ex('croci').sheetLoads?.[6]).toEqual([14, 16]);
    expect(ex('pressa').sheetLoads?.[1]).toEqual([220]);
  });
  it('le ripetizioni scritte a mano non diventano carichi', () => {
    expect(ex('dannunzio').sheetLoads).toEqual({ 5: [6], 6: [6] });
    expect(ex('rotella').sheetLoads).toBeUndefined();
  });
  it('si salvano e si rileggono', () => {
    const back = normalizeProgram(JSON.parse(JSON.stringify(program)));
    expect(back?.days[0].exercises[0].sheetLoads).toEqual(ex('distensioni').sheetLoads);
  });
  it('la settimana senza carichi usa l\'ultima settimana prima', () => {
    const e = { ...ex('distensioni'), sheetLoads: { 1: [72], 3: [62] } };
    expect(sheetLoadsFor(e, 3)).toEqual([62]);
    expect(sheetLoadsFor(e, 5)).toEqual([62]);
    expect(sheetLoadsFor(e, 2)).toEqual([72]);
  });
});

describe('peso proposto all\'inizio dell\'allenamento', () => {
  const day = (weeks: Record<number, string>, extra: Record<string, unknown> = {}): ProgramDay => ({
    id: 'giorno-1', title: 'Giorno 1',
    exercises: [{ id: 'ex-1', name: 'Panca piana', sectionType: 'progressione', restTimeSec: 120, weeks, ...extra }]
  });
  const session = (kg: number[], reps = 8): WorkoutSession => ({
    id: 's1', date: '2026-11-30', startedAt: 1, endedAt: 2, dayId: 'giorno-1', dayTitle: 'Giorno 1', weekNumber: 1,
    durationMinutes: 50, totalVolumeKg: 0,
    sets: kg.map((w, i) => ({ exerciseId: 'ex-1', exerciseName: 'Panca piana', setIndex: i, weightKg: w, reps }))
  });
  const weights = (d: ProgramDay, sessions: WorkoutSession[] = [], week = 1) => buildDraft(d, week, sessions).sets['ex-1'].map((s) => s.weightKg);

  it('il carico del coach vince sull\'ultima volta', () => {
    expect(weights(day({ 1: '3x10 40kg' }), [session([35, 35, 35])])).toEqual([40, 40, 40]);
    expect(weights(day({ 1: '4x8 60/65/70/75 kg' }))).toEqual([60, 65, 70, 75]);
  });
  it('senza carico del coach: l\'ultima volta, poi il foglio, poi 20 kg', () => {
    expect(weights(day({ 1: '3x10' }), [session([35, 37.5, 40])])).toEqual([35, 37.5, 40]);
    expect(weights(day({ 1: '3x10' }, { sheetLoads: { 1: [72] } }))).toEqual([72, 72, 72]);
    expect(weights(day({ 1: '3x10' }))).toEqual([20, 20, 20]);
  });
  it('«+2,5 kg» si aggiunge all\'ultima volta', () => {
    expect(weights(day({ 1: '3x10 +2,5 kg' }), [session([40, 40, 40])])).toEqual([42.5, 42.5, 42.5]);
  });
  it('corpo libero parte da 0, con la zavorra dal suo peso', () => {
    expect(weights(day({ 1: '3x12 corpo libero' }))).toEqual([0, 0, 0]);
    expect(weights(day({ 1: '3x8 zavorra 10' }))).toEqual([10, 10, 10]);
  });
  it('la percentuale si calcola sul massimale stimato', () => {
    // 100 kg × 5 → massimale stimato 116,7 kg; 80% → 93,5 kg
    expect(weights(day({ 1: '5x5 @80%' }), [session([100], 5)])).toEqual([93.5, 93.5, 93.5, 93.5, 93.5]);
    expect(weights(day({ 1: '5x5 @80%' }))).toEqual([20, 20, 20, 20, 20]);
  });
  it('plannedWeights da sola', () => {
    expect(plannedWeights({ sets: 3, last: [], fallback: 20, load: { kg: [20], kgMax: 24 } })).toEqual([20, 20, 20]);
    expect(plannedWeights({ sets: 2, last: [10], fallback: 20, load: { addKg: -5 } })).toEqual([5, 5]);
  });
});

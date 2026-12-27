import { describe, expect, it } from 'vitest';
import type { WorkoutProgram } from '../../types';
import { mealOf, normalizeGrants, normalizeProposals, toProgram, toSession, type Proposal } from '../assistant';
import { planFor } from '../activity';
import { ASSISTANT_DAY_ID, isOffProgramSession } from '../lessons';
import { normalizeProgram, normalizeSession } from '../../services/normalize';

const read = (kind: string, data: object) => normalizeProposals({ p1: { kind, at: 1, by: 'Claude', data } })[0];
const program = { title: 'Mia', athlete: 'Io', trainer: '', totalWeeks: 6, guidelines: { modalitaEsecuzione: [], progressione: '', cedimento: '' }, days: [{ id: 'g1', title: 'Giorno A', exercises: [{ id: 'e1', name: 'Panca piana', sectionType: 'progressione', restTimeSec: 90, weeks: { 1: '4X8' } }] }] } as WorkoutProgram;

describe('proposte di Claude', () => {
  it('ignora quello che non è valido e toglie i caratteri nascosti', () => {
    expect(normalizeProposals(null)).toEqual([]);
    expect(normalizeProposals({ a: null, b: { kind: 'boh', data: {} }, c: { kind: 'water', data: { date: 'ieri', ml: 5 } }, d: { kind: 'water', data: { date: '2026-12-01', ml: -5 } }, e: { kind: 'measurement', data: { date: '2026-12-01', weight_kg: 9999 } }, f: { kind: 'program', data: { total_weeks: 4, days: [] } } })).toEqual([]);
    expect(read('meal', { date: '2026-12-01', meal: 'boh', foods: [{ name: 'Ri\u202Eso\n', kcal: 100, protein_g: -1 }] })).toMatchObject({ data: { mealType: 'altro', foods: [{ name: 'Ri so', kcal: 100, proteinG: undefined }] } });
  });

  it('pasto: calorie mancanti dai macro, data troppo vecchia da scegliere', () => {
    const p = read('meal', { date: '2020-01-01', meal: 'pranzo', foods: [{ name: 'Pasta', protein_g: 10, carbs_g: 50, fat_g: 5 }] }) as Extract<Proposal, { kind: 'meal' }>;
    expect(p.data.foods[0]).toMatchObject({ kcal: 285, kcalEstimated: true });
    expect(mealOf(p.data, '2026-12-27').date).toBeUndefined();
  });

  it('allenamento della scheda: stesso esercizio, volume, settimana; fuori scheda non sposta i giorni', () => {
    const p = read('workout', { date: '2026-12-20', title: 'Petto', start_time: '18:30', minutes: 50, program_day_id: 'g1', program_week: 2, exercises: [{ name: 'panca PIANA', sets: [{ weight_kg: 60, reps: 8 }] }, { name: 'Dip', note: 'facile', sets: [{ reps: 10 }] }] }) as Extract<Proposal, { kind: 'workout' }>;
    const s = toSession(p.id, p.data, program, [], 'Allenamento');
    expect(s).toMatchObject({ id: 's-p1', dayId: 'g1', dayTitle: 'Giorno A', weekNumber: 2, totalVolumeKg: 480, durationMinutes: 50 });
    expect(s.sets[0]).toMatchObject({ exerciseId: 'e1', exerciseName: 'Panca piana' });
    expect(s.sheetsSynced).toBeUndefined();
    expect(new Date(s.startedAt).getHours()).toBe(18);
    expect(normalizeSession(s as never).sets).toHaveLength(2);
    const off = toSession('p2', { ...p.data, dayId: 'sparito' }, program, [], 'Allenamento');
    expect(off).toMatchObject({ dayId: ASSISTANT_DAY_ID, dayTitle: 'Petto' });
    expect(isOffProgramSession(off)).toBe(true);
  });

  it('scheda: ogni settimana ha la sua prescrizione, leggibile da Ferro, senza foglio del coach', () => {
    const p = read('program', { title: 'Nuova', total_weeks: 3, days: [{ title: 'A', exercises: [{ name: 'Squat', prescription: '4x8', library_id: 'Inventato', rest_sec: 90, week_overrides: { 3: '2x8', 9: '1x1' } }] }] }) as Extract<Proposal, { kind: 'program' }>;
    const next = toProgram(p.id, p.data, 'Io', [], '2026-12-27');
    expect(next.days[0].exercises[0]).toMatchObject({ weeks: { 1: '4x8', 2: '4x8', 3: '2x8' }, restTimeSec: 90, libraryId: undefined });
    expect(planFor(next.days[0].exercises[0], 1).kind).toBe('carico');
    expect(next.source).toBeUndefined();
    expect(normalizeProgram(next)).toMatchObject({ title: 'Nuova', athlete: 'Io', totalWeeks: 3 });
  });

  it('collegamenti: mostra solo quelli completati', () => {
    expect(normalizeGrants({ a1: { name: 'Claude', seq: 0, at: 1 }, a2: { name: 'Claude', seq: 2, at: 1, lastAt: 5, health: true, propose: 'sì' } })).toEqual([{ id: 'a2', name: 'Claude', at: 1, lastAt: 5, health: true, propose: false }]);
  });
});

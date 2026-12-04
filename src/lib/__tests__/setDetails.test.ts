import { describe, expect, it } from 'vitest';
import type { ProgramDay, ProgramExercise, SetLog, WorkoutProgram, WorkoutSession } from '../../types';
import {
  isUnilateral, lastNoteFor, logicalIndexes, logicalSetCount, mergeSides, nextDrop, plannedExerciseId, sessionNotes,
  setLabel, splitSides, substituteId, swapOptions
} from '../setDetails';
import { volumeOf } from '../stats';
import { normalizeSession } from '../../services/normalize';
import { computeBonusDay } from '../bonusDay';
import { planAnnotations } from '../sheetWrite';
import { buildDraft, isValidDraft } from '../../components/workout/draft';

const open = (weightKg = 20, reps = 10): SetLog => ({ weightKg, reps, completed: false });

describe('serie per lato', () => {
  it('divide le serie da fare in sinistro e destro e lascia quelle fatte', () => {
    const list = [{ ...open(), completed: true }, open(), open()];
    const split = splitSides(list);
    expect(split.map((s) => s.side ?? '-')).toEqual(['-', 'sx', 'dx', 'sx', 'dx']);
    expect(logicalIndexes(split)).toEqual([0, 1, 1, 2, 2]);
    expect(logicalSetCount(split)).toBe(3);
    expect(setLabel(split, 2)).toBe('Serie 2 · Dx');
    expect(setLabel(split, 0)).toBe('Serie 1');
    expect(isUnilateral(split)).toBe(true);
  });
  it('riunisce le coppie ancora da fare', () => {
    const split = splitSides([open(), open()]);
    split[0] = { ...split[0], completed: true };
    const merged = mergeSides(split);
    // la serie 1 ha già il lato sinistro fatto: resta divisa a metà, la 2 torna intera
    expect(merged.map((s) => s.side ?? '-')).toEqual(['sx', '-', '-']);
    expect(isUnilateral(mergeSides(splitSides([open(), open()])))).toBe(false);
  });
});

describe('dropset', () => {
  it('propone circa il 20% in meno al passo del carico', () => {
    expect(nextDrop({ weightKg: 60, reps: 8 }, 2.5)).toEqual({ weightKg: 47.5, reps: 8 });
    expect(nextDrop({ weightKg: 10, reps: 12 }, 1)).toEqual({ weightKg: 8, reps: 12 });
    // con carichi piccoli scende almeno di un passo
    expect(nextDrop({ weightKg: 5, reps: 10 }, 5)).toEqual({ weightKg: 0, reps: 10 });
  });
  it('il volume conta anche le scalate', () => {
    expect(volumeOf([{ weightKg: 60, reps: 8, drops: [{ weightKg: 50, reps: 6 }, { weightKg: 40, reps: 5 }] }])).toBe(480 + 300 + 200);
    expect(volumeOf([{ weightKg: 60, reps: 8 }])).toBe(480);
  });
});

const session = (id: string, date: string, extra: Partial<WorkoutSession>): WorkoutSession => {
  const startedAt = Date.parse(`${date}T18:00:00`);
  return { id, date, startedAt, endedAt: startedAt + 3_600_000, dayId: 'a', dayTitle: 'A', weekNumber: 1, durationMinutes: 60, totalVolumeKg: 0, sets: [], ...extra };
};

describe('nota della volta scorsa', () => {
  it('trova l\'ultima nota per id o per nome', () => {
    const sessions = [
      session('s1', '2026-11-02', { notes: [{ exerciseId: 'a1', exerciseName: 'Leg press', text: 'sedile al 4' }] }),
      session('s2', '2026-11-09', { notes: [{ exerciseId: 'x', exerciseName: 'LEG PRESS', text: 'piedi alti' }] }),
      session('s3', '2026-11-12', { notes: [] })
    ];
    expect(lastNoteFor(sessions, 'a1', 'Leg press')).toEqual({ text: 'piedi alti', date: '2026-11-09' });
    expect(lastNoteFor(sessions, 'zz', 'Panca')).toBeNull();
  });
  it('salva solo le note non vuote', () => {
    expect(sessionNotes([{ exerciseId: 'a', exerciseName: 'A', text: '  ' }, { exerciseId: 'b', exerciseName: 'B', text: ' ok ' }]))
      .toEqual([{ exerciseId: 'b', exerciseName: 'B', text: 'ok' }]);
  });
});

describe('salvataggio', () => {
  it('lato, scalate, sostituto e note sopravvivono e i dati vecchi restano validi', () => {
    const s = normalizeSession(JSON.parse(JSON.stringify({
      id: 's', date: '2026-11-05', dayId: 'a',
      sets: [
        { exerciseId: 'a1', exerciseName: 'Affondi', setIndex: 0, weightKg: 12, reps: 10, side: 'sx' },
        { exerciseId: 'a1', exerciseName: 'Affondi', setIndex: 0, weightKg: 12, reps: 9, side: 'dx' },
        { exerciseId: 'sub-hacksquat', exerciseName: 'Hack squat', setIndex: 0, weightKg: 60, reps: 8, replaces: 'a2', drops: [{ weightKg: 50, reps: 6 }, { weightKg: 'x', reps: 0 }] },
        { exerciseId: 'a3', exerciseName: 'Panca', setIndex: 0, weightKg: 40, reps: 10, side: 'centro' }
      ],
      notes: [{ exerciseId: 'a1', exerciseName: 'Affondi', text: 'passo lungo' }, { exerciseId: 'a2', exerciseName: 'X', text: '' }]
    })));
    expect(s.sets[0].side).toBe('sx');
    expect(s.sets[2]).toMatchObject({ replaces: 'a2', drops: [{ weightKg: 50, reps: 6 }] });
    expect('side' in s.sets[3]).toBe(false);
    expect(s.notes).toEqual([{ exerciseId: 'a1', exerciseName: 'Affondi', text: 'passo lungo' }]);
    expect(s.totalVolumeKg).toBe(120 + 108 + 480 + 300 + 400);
    const old = normalizeSession({ id: 'o', date: '2026-01-01', sets: [{ exerciseId: 'a', exerciseName: 'A', setIndex: 0, weightKg: 10, reps: 10 }] });
    expect(old.notes).toBeUndefined();
    expect(Object.keys(old.sets[0])).not.toContain('drops');
  });
  it('la bozza con i campi nuovi è valida, quella rovinata no', () => {
    const base = { dayId: 'a', week: 1, startedAt: null, exIndex: 0, setIndex: 0, hr: { sum: 0, count: 0, max: 0 }, sets: { a1: [{ ...open(), side: 'sx', drops: [{ weightKg: 10, reps: 5 }] }] } };
    expect(isValidDraft({ ...base, notes: { a1: 'ok' }, swaps: { a1: { id: 'sub-x', name: 'X' } } })).toBe(true);
    expect(isValidDraft({ ...base, notes: { a1: 3 } })).toBe(false);
    expect(isValidDraft({ ...base, swaps: { a1: { name: 'X' } } })).toBe(false);
    expect(isValidDraft({ ...base, sets: { a1: [{ ...open(), drops: [{ weightKg: '10', reps: 5 }] }] } })).toBe(false);
  });
});

const ex = (id: string, name: string, presc = '3X10', sheetRow?: number): ProgramExercise => ({
  id, name, sectionType: 'progressione', restTimeSec: 90, weeks: { 1: presc }, sheetRow
});
const day = (id: string, exercises: ProgramExercise[]): ProgramDay => ({ id, title: `Giorno ${id.toUpperCase()}`, exercises });
const program: WorkoutProgram = {
  title: 'Scheda', athlete: '', trainer: '', totalWeeks: 1,
  guidelines: { modalitaEsecuzione: [], progressione: '', cedimento: '' },
  days: [day('a', [ex('a1', 'Affondi', '2X10', 5), ex('a2', 'Leg press', '2X10', 6)]), day('b', [ex('b1', 'Hack squat', '3X8', 10), ex('b2', 'Affondi')])],
  source: { tab: 'SCHEDA', weekCols: { 1: 3 }, annotate: true }
};

describe('scheda, giorno bonus e foglio del coach', () => {
  const s = session('s1', '2026-11-04', {
    sets: [
      { exerciseId: 'a1', exerciseName: 'Affondi', setIndex: 0, weightKg: 12, reps: 10, side: 'sx' },
      { exerciseId: 'a1', exerciseName: 'Affondi', setIndex: 0, weightKg: 12, reps: 10, side: 'dx' },
      { exerciseId: 'a1', exerciseName: 'Affondi', setIndex: 1, weightKg: 14, reps: 10, side: 'sx' },
      { exerciseId: 'a1', exerciseName: 'Affondi', setIndex: 1, weightKg: 14, reps: 9, side: 'dx' },
      { exerciseId: 'b1', exerciseName: 'Hack squat', setIndex: 0, weightKg: 60, reps: 10, replaces: 'a2' },
      { exerciseId: 'b1', exerciseName: 'Hack squat', setIndex: 1, weightKg: 60, reps: 10, replaces: 'a2' }
    ]
  });
  it('i due lati contano una serie e il sostituto vale per l\'esercizio della scheda', () => {
    expect(plannedExerciseId(s.sets[4])).toBe('a2');
    // giorno A completo: niente bonus per A; il giorno B non è saltato (viene dopo)
    expect(computeBonusDay(program, [s], '2026-11-04')).toBeNull();
  });
  it('nel foglio un carico per serie e niente sostituti', () => {
    const cells = planAnnotations(program, s);
    expect(cells).toEqual([expect.objectContaining({ a1: 'D5', exerciseName: 'Affondi', value: '2X10 · 12/14 kg' })]);
  });
  it('la volta dopo si riparte per lato con un carico per serie', () => {
    const d = buildDraft(program.days[0], 1, [s]);
    expect(d.sets.a1.map((x) => `${x.side}:${x.weightKg}`)).toEqual(['sx:12', 'dx:12', 'sx:14', 'dx:14']);
    expect(isUnilateral(d.sets.a2)).toBe(false);
  });
  it('propone come sostituti gli esercizi degli altri giorni e quelli già fatti, non quelli di oggi', () => {
    const opts = swapOptions(program, program.days[0], [session('s0', '2026-10-01', { sets: [{ exerciseId: 'z', exerciseName: 'Pressa 45°', setIndex: 0, weightKg: 100, reps: 10 }] })]);
    expect(opts.map((o) => o.name)).toEqual(['Hack squat', 'Pressa 45°']);
    expect(opts[0]).toMatchObject({ id: 'b1', hint: 'Giorno B' });
    expect(substituteId('Hack Squat 45°')).toBe('sub-hacksquat45');
  });
});

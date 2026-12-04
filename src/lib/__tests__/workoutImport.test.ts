import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildSessions, detectFormat, exerciseNames, ImportError, parseCsv, parseDateTime, parseDuration, parseHistoryCsv, type ParsedHistory } from '../workoutImport';
import { autoTarget, EN_ALIAS_IDS, keepName, libraryIdFor, type TargetContext } from '../importMatch';
import { isOffProgramSession } from '../lessons';
import { inferStartDate } from '../measuresSheet';
import { suggestNext } from '../../components/workout/draft';
import { computeBonusDay } from '../bonusDay';
import { DEFAULT_PROGRAM } from '../../data/defaultProgram';
import type { LibraryExercise } from '../exerciseLibrary';
import type { WorkoutSession } from '../../types';

const fixture = (name: string) => readFileSync(join(__dirname, 'fixtures', 'import', name), 'utf8');
const library = JSON.parse(readFileSync(join(__dirname, '..', '..', '..', 'public', 'data', 'exercises.json'), 'utf8')) as LibraryExercise[];
const local = (y: number, mo: number, d: number, h = 0, mi = 0, s = 0) => new Date(y, mo - 1, d, h, mi, s).getTime();
const ctx: TargetContext = { program: DEFAULT_PROGRAM, library, catalogName: (id) => (id === 'Barbell_Bench_Press_-_Medium_Grip' ? 'Panca piana con bilanciere' : undefined) };
const byName = (h: ParsedHistory) => (n: string) => autoTarget(n, ctx);

describe('CSV', () => {
  it('legge virgolette, virgole e a capo dentro le celle, separatore «,» o «;»', () => {
    expect(parseCsv('a,b\n"x, y","di ""lui"""\r\n')).toEqual([['a', 'b'], ['x, y', 'di "lui"']]);
    expect(parseCsv('﻿"a";"b"\n"1,5";"2"')).toEqual([['a', 'b'], ['1,5', '2']]);
    expect(parseCsv('a,b\n"riga\ndue",3')).toEqual([['a', 'b'], ['riga\ndue', '3']]);
  });

  it('riconosce i formati dall’intestazione', () => {
    const head = (f: string) => parseCsv(fixture(f))[0];
    expect(detectFormat(head('strong-classico.csv'))).toBe('strong-classic');
    expect(detectFormat(head('strong-metrico.csv'))).toBe('strong-metric');
    expect(detectFormat(head('strong-unita.csv'))).toBe('strong-units');
    expect(detectFormat(head('hevy-kg.csv'))).toBe('hevy');
    expect(detectFormat(head('hevy-lbs-it.csv'))).toBe('hevy');
    expect(detectFormat(['Data', 'Esercizio', 'Peso'])).toBeNull();
    expect(() => parseHistoryCsv('Data,Esercizio\n2026-01-01,Panca')).toThrow(ImportError);
  });

  it('durate e date di Strong e Hevy', () => {
    expect(parseDuration('1h 5m')).toBe(3900);
    expect(parseDuration('58m')).toBe(3480);
    expect(parseDuration('2h')).toBe(7200);
    expect(parseDuration('1:05:30')).toBe(3930);
    expect(parseDuration('3600')).toBe(3600);
    expect(parseDateTime('2026-09-01 18:32:10')).toBe(local(2026, 9, 1, 18, 32, 10));
    expect(parseDateTime('15 Nov 2026, 18:02')).toBe(local(2026, 11, 15, 18, 2));
    expect(parseDateTime('3 lug 2026, 06:45')).toBe(local(2026, 7, 3, 6, 45));
    expect(parseDateTime('12 dic 2025, 20:10')).toBe(local(2025, 12, 12, 20, 10));
    expect(parseDateTime('5 janv. 2026, 07:00')).toBe(local(2026, 1, 5, 7));
    expect(parseDateTime('9 juil. 2026, 07:00')).toBe(local(2026, 7, 9, 7));
    expect(parseDateTime('9 juin 2026, 07:00')).toBe(local(2026, 6, 9, 7));
    expect(parseDateTime('3. Okt. 2026, 19:00')).toBe(local(2026, 10, 3, 19));
    expect(parseDateTime('Jul 15, 2026, 9:52 PM')).toBe(local(2026, 7, 15, 21, 52));
    expect(parseDateTime('ieri')).toBeNaN();
  });
});

describe('Strong', () => {
  it('formato classico: salta Rest Timer e serie vuote, tiene il tipo di serie, chiede l’unità', () => {
    const h = parseHistoryCsv(fixture('strong-classico.csv'));
    expect(h).toMatchObject({ source: 'strong', format: 'strong-classic', needsUnit: true, badRows: 0 });
    expect(h.workouts.map((w) => w.title)).toEqual(['Push A', 'Pull A', 'Gambe']);
    const [push, pull] = h.workouts;
    expect(push.start).toBe(local(2026, 9, 1, 18, 32, 10));
    expect(push.end - push.start).toBe(3900 * 1000);
    expect(push.exercises[0]).toEqual({
      name: 'Bench Press (Barbell)',
      sets: [
        { weightKg: 40, reps: 10, kind: 'warmup' },
        { weightKg: 80, reps: 8, kind: 'normal' },
        { weightKg: 80, reps: 7, kind: 'normal' },
        { weightKg: 77.5, reps: 8, kind: 'normal' }
      ]
    });
    expect(push.exercises[1].sets.map((s) => s.kind)).toEqual(['normal', 'normal', 'drop']);
    // plank a tempo, corsa con distanza (km con l'unità kg), trazione vuota saltata
    expect(pull.exercises.find((e) => e.name === 'Plank')?.sets).toEqual([{ weightKg: 0, reps: 0, durationSec: 60, kind: 'normal' }]);
    expect(pull.exercises.find((e) => e.name === 'Running')?.sets).toEqual([{ weightKg: 0, reps: 0, durationSec: 1080, distanceM: 3200, kind: 'normal' }]);
    expect(pull.exercises.some((e) => e.name === 'Pull Up')).toBe(false);
  });

  it('formato classico in libbre: pesi in kg e distanze in miglia', () => {
    const h = parseHistoryCsv(fixture('strong-classico.csv'), 'lb');
    expect(h.workouts[0].exercises[0].sets[1].weightKg).toBe(36.29);
    expect(h.workouts[1].exercises.find((e) => e.name === 'Running')?.sets[0].distanceM).toBe(5150);
  });

  it('formato metrico con «;», virgola decimale e vogatore', () => {
    const h = parseHistoryCsv(fixture('strong-metrico.csv'));
    expect(h).toMatchObject({ format: 'strong-metric', needsUnit: false });
    const [upper, lower] = h.workouts;
    expect(upper.end - upper.start).toBe(3900 * 1000);
    expect(upper.exercises.map((e) => e.name)).toEqual(['Bench Press (Dumbbell)', 'Triceps Rope Pushdown', 'Rowing (Machine)']);
    expect(upper.exercises[1].sets[0].weightKg).toBe(22.5);
    expect(upper.exercises[2].sets[0]).toEqual({ weightKg: 0, reps: 0, durationSec: 480, distanceM: 2000, kind: 'normal' });
    expect(lower.exercises[0].sets).toHaveLength(2);
  });

  it('formato con unità per riga', () => {
    const h = parseHistoryCsv(fixture('strong-unita.csv'));
    expect(h.format).toBe('strong-units');
    expect(h.workouts[0].exercises[0].sets[0].weightKg).toBe(102.06);
    expect(h.workouts[0].exercises[1].sets[0]).toMatchObject({ distanceM: 5000, durationSec: 900 });
    expect(h.workouts[0].end - h.workouts[0].start).toBe(58 * 60 * 1000);
  });
});

describe('Hevy', () => {
  it('kg, riscaldamento, drop set e cedimento, superset ricomposti per esercizio', () => {
    const h = parseHistoryCsv(fixture('hevy-kg.csv'));
    expect(h).toMatchObject({ source: 'hevy', format: 'hevy', needsUnit: false });
    const [push, legs] = h.workouts;
    expect(push).toMatchObject({ title: 'Push Day', start: local(2026, 11, 15, 18, 2), end: local(2026, 11, 15, 19, 10) });
    expect(push.exercises[0].sets.map((s) => s.kind)).toEqual(['warmup', 'normal', 'normal', 'failure']);
    expect(push.exercises.find((e) => e.name === 'Lateral Raise (Cable)')?.sets).toEqual([
      { weightKg: 7.5, reps: 15, kind: 'normal' },
      { weightKg: 5, reps: 10, kind: 'drop' }
    ]);
    expect(push.exercises.find((e) => e.name === 'Treadmill')?.sets[0]).toMatchObject({ distanceM: 1500, durationSec: 600 });
    expect(legs.exercises).toHaveLength(3);
  });

  it('libbre, miglia e mesi in italiano', () => {
    const h = parseHistoryCsv(fixture('hevy-lbs-it.csv'));
    expect(h.workouts.map((w) => w.start)).toEqual([local(2025, 12, 12, 20, 10), local(2026, 7, 3, 6, 45)]);
    expect(h.workouts[1].exercises[0].sets[0].weightKg).toBe(102.06);
    expect(h.workouts[1].exercises[1].sets[0].distanceM).toBe(3219);
    expect(h.workouts[0].exercises[0].sets[0].weightKg).toBe(13.61);
  });
});

describe('collegamento degli esercizi', () => {
  it('la tabella inglese punta solo a esercizi che esistono nella libreria', () => {
    const ids = new Set(library.map((e) => e.id));
    expect(EN_ALIAS_IDS.filter((id) => !ids.has(id))).toEqual([]);
  });

  it.each([
    ['Bench Press (Barbell)', 'Barbell_Bench_Press_-_Medium_Grip'],
    ['Bench Press (Dumbbell)', 'Dumbbell_Bench_Press'],
    ['Incline Bench Press (Dumbbell)', 'Incline_Dumbbell_Press'],
    ['Bench Press - Close Grip (Barbell)', 'Close-Grip_Barbell_Bench_Press'],
    ['Squat (Barbell)', 'Barbell_Squat'],
    ['Romanian Deadlift (Dumbbell)', 'Stiff-Legged_Dumbbell_Deadlift'],
    ['Overhead Press (Barbell)', 'Barbell_Shoulder_Press'],
    ['Shoulder Press (Machine)', 'Machine_Shoulder_Military_Press'],
    ['Lateral Raise (Dumbbell)', 'Side_Lateral_Raise'],
    ['Lateral Raise (Cable)', 'Cable_Seated_Lateral_Raise'],
    ['Lat Pulldown - Close Grip (Cable)', 'Close-Grip_Front_Lat_Pulldown'],
    ['Seated Cable Row - V Grip (Cable)', 'Seated_Cable_Rows'],
    ['Bent Over One Arm Row (Dumbbell)', 'One-Arm_Dumbbell_Row'],
    ['Iso-Lateral Row (Machine)', 'Leverage_Iso_Row'],
    ['Rowing (Machine)', 'Rowing_Stationary'],
    ['Chest Fly (Machine)', 'Butterfly'],
    ['Triceps Pushdown (Cable - Straight Bar)', 'Triceps_Pushdown'],
    ['Skullcrusher (Barbell)', 'Lying_Triceps_Press'],
    ['Seated Leg Curl (Machine)', 'Seated_Leg_Curl'],
    ['Hip Adductor (Machine)', 'Thigh_Adductor'],
    ['Pull Up (Assisted)', 'Band_Assisted_Pull-Up'],
    ['Treadmill', 'Running_Treadmill'],
    ['Panca piana manubri', 'Dumbbell_Bench_Press']
  ])('%s → %s', (name, id) => {
    expect(libraryIdFor(name, library)).toBe(id);
  });

  it('un nome inglese sconosciuto resta senza collegamento (meglio nessuno che quello sbagliato)', () => {
    expect(libraryIdFor('Landmine Press', library)).toBeUndefined();
    expect(libraryIdFor('Burpee', library)).toBeUndefined();
  });

  it('prima la scheda (record e carichi continuano), poi il catalogo, poi il nome del file', () => {
    expect(autoTarget('Chest Press (Machine)', ctx)).toEqual({ kind: 'scheda', exerciseId: 'ex-1-1', exerciseName: 'Chest press presa sopra', libraryId: 'Leverage_Chest_Press' });
    expect(autoTarget('Leg Press', ctx)).toMatchObject({ kind: 'scheda', exerciseId: 'ex-2-1' });
    expect(autoTarget('Pressa 45°', ctx)).toMatchObject({ kind: 'scheda', exerciseId: 'ex-2-1' });
    expect(autoTarget('Bench Press (Barbell)', ctx)).toEqual({ kind: 'catalogo', exerciseId: 'lib-Barbell_Bench_Press_-_Medium_Grip', exerciseName: 'Panca piana con bilanciere', libraryId: 'Barbell_Bench_Press_-_Medium_Grip' });
    expect(autoTarget('Squat (Barbell)', ctx)).toMatchObject({ kind: 'catalogo', exerciseId: 'lib-Barbell_Squat', exerciseName: 'Squat (Barbell)' });
    expect(autoTarget('Landmine Press', ctx)).toEqual({ kind: 'nome', exerciseId: 'imp-landmine-press', exerciseName: 'Landmine Press' });
  });
});

describe('sedute importate', () => {
  const gym: WorkoutSession = {
    id: 's1', date: '2026-11-17', startedAt: local(2026, 11, 17, 7, 40), endedAt: local(2026, 11, 17, 8, 30),
    dayId: 'giorno-1', dayTitle: 'Giorno 1', weekNumber: 2, durationMinutes: 50, totalVolumeKg: 3000, sets: []
  };

  it('diventano sedute fuori scheda, senza riscaldamento, già «inviate» a Health Connect', () => {
    const h = parseHistoryCsv(fixture('strong-classico.csv'));
    const { sessions, duplicates } = buildSessions(h, byName(h), []);
    expect(duplicates).toBe(0);
    expect(sessions.map((s) => s.dayTitle)).toEqual(['Gambe', 'Pull A', 'Push A']);
    const push = sessions[2];
    expect(push).toMatchObject({
      id: `imp-strong-${local(2026, 9, 1, 18, 32, 10)}`, date: '2026-09-01', dayId: 'importata', weekNumber: 0, durationMinutes: 65,
      importedFrom: 'strong', healthSynced: true, hcSynced: true
    });
    expect(push.sets.filter((s) => s.exerciseName === 'Panca piana con bilanciere').map((s) => [s.setIndex, s.weightKg, s.reps])).toEqual([[0, 80, 8], [1, 80, 7], [2, 77.5, 8]]);
    expect(push.sets.find((s) => s.exerciseId === 'ex-1-1')).toMatchObject({ exerciseName: 'Chest press presa sopra', weightKg: 60, reps: 12 });
    expect(push.totalVolumeKg).toBe(80 * 8 + 80 * 7 + 77.5 * 8 + 10 * 15 + 10 * 13 + 6 * 12 + 60 * 12 + 25 * 10);
    expect(isOffProgramSession(push)).toBe(true);
    // con il riscaldamento
    expect(buildSessions(h, byName(h), [], { warmups: true }).sessions[2].sets.filter((s) => s.exerciseId === 'lib-Barbell_Bench_Press_-_Medium_Grip')).toHaveLength(4);
  });

  it('reimportare lo stesso file non crea doppioni; salta anche le sedute già registrate in Ferro', () => {
    const h = parseHistoryCsv(fixture('hevy-kg.csv'));
    const first = buildSessions(h, keepName, [gym]);
    // Leg Day (7:30-8:45) si sovrappone alla seduta di Ferro (7:40-8:30)
    expect(first).toMatchObject({ duplicates: 1 });
    expect(first.sessions.map((s) => s.dayTitle)).toEqual(['Push Day']);
    const again = buildSessions(h, keepName, [gym, ...first.sessions]);
    expect(again).toEqual({ sessions: [], duplicates: 2 });
  });

  it('non spostano il giorno da fare, il giorno bonus né la data d’inizio della scheda', () => {
    const h = parseHistoryCsv(fixture('strong-classico.csv'));
    const imported = buildSessions(h, byName(h), []).sessions;
    const mine = { ...gym, dayId: 'giorno-1', weekNumber: 2 };
    expect(suggestNext(DEFAULT_PROGRAM, [...imported, mine])).toEqual(suggestNext(DEFAULT_PROGRAM, [mine]));
    expect(inferStartDate(DEFAULT_PROGRAM, [...imported, mine])).toBe(inferStartDate(DEFAULT_PROGRAM, [mine]));
    expect(computeBonusDay(DEFAULT_PROGRAM, [...imported, mine], '2026-11-19')).toEqual(computeBonusDay(DEFAULT_PROGRAM, [mine], '2026-11-19'));
  });

  it('elenca gli esercizi dal più usato', () => {
    const h = parseHistoryCsv(fixture('strong-classico.csv'));
    expect(exerciseNames(h).slice(0, 2)).toEqual([{ name: 'Bench Press (Barbell)', sets: 4 }, { name: 'Lateral Raise (Dumbbell)', sets: 3 }]);
  });
});

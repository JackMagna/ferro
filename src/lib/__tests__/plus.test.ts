import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { isPlus, setPlus, subscribePlus } from '../plus';
import { ACCENTS, DIGITS, normalizeStyle } from '../theme';
import { notesOf, SOUND_PACKS, type SoundPack } from '../soundPacks';
import { alarmSamples } from '../lockAlarm';
import { beatAt, COUNT_IN, DEFAULT_TEMPO, normalizeTempo, repSeconds, tempoText } from '../metronome';
import { changePercent, exerciseLookup, forecastMax, loadForReps, muscleTotals, periodTotals, splitPeriods } from '../plusStats';
import { DEFAULT_DND, dndTarget, MAX_WORKOUT_MS, normalizeDnd, profileForDay } from '../dnd';
import type { LibraryExercise } from '../exerciseLibrary';
import type { ProgramDay, SetEntry, WorkoutProgram, WorkoutSession } from '../../types';

describe('Ferro Plus: accesso', () => {
  afterEach(() => setPlus(false));
  it('spento finché Firestore non dice il contrario, e avvisa solo quando cambia', () => {
    const cb = vi.fn();
    const stop = subscribePlus(cb);
    expect(isPlus()).toBe(false);
    setPlus(true);
    setPlus(true);
    expect(isPlus()).toBe(true);
    expect(cb).toHaveBeenCalledTimes(1);
    stop();
  });
  it('le regole non lasciano scrivere plus/{uid} a nessun client', () => {
    const rules = readFileSync('firestore.rules', 'utf8');
    expect(rules).toMatch(/match \/plus\/\{userId\} \{[^}]*allow list, write: if false;/);
  });
});

describe('Ferro Plus: stile e suoni', () => {
  it('stile non valido: si torna a quello del tema', () => {
    expect(normalizeStyle(null)).toEqual({ accent: 'tema', digits: 'tema' });
    expect(normalizeStyle({ accent: 'oro', digits: 'led' })).toEqual({ accent: 'tema', digits: 'led' });
  });
  it('ogni colore e ogni stile di cifre è in index.css', () => {
    const css = readFileSync('src/index.css', 'utf8');
    for (const a of ACCENTS) if (a.id !== 'tema') expect(css).toMatch(new RegExp(`data-accent=["']?${a.id}`));
    for (const d of DIGITS) if (d.id !== 'tema') expect(css).toMatch(new RegExp(`data-digits=["']?${d.id}`));
  });
  it('ogni raccolta ha tutti i segnali, e il segnale finale sta nel file a schermo bloccato', () => {
    for (const { id } of SOUND_PACKS) {
      for (const cue of ['tick', 'setDone', 'restOver'] as const) expect(notesOf(id, cue).length).toBeGreaterThan(0);
      expect(Math.max(...notesOf(id, 'restOver').map((n) => n.at + n.duration))).toBeLessThan(1.21);
      expect(alarmSamples(5, id).slice(5 * 8000, 5.1 * 8000).some((v) => Math.abs(v - 128) > 20)).toBe(true);
    }
    expect(notesOf('sconosciuta' as SoundPack, 'tick')).toEqual(notesOf('classico', 'tick'));
  });
});

describe('Ferro Plus: metronomo', () => {
  it('conto alla rovescia, poi discesa, fermo e salita', () => {
    const beats = Array.from({ length: COUNT_IN + 6 }, (_, n) => beatAt(n, DEFAULT_TEMPO));
    expect(beats.slice(0, 3).map((b) => [b.phase, b.left])).toEqual([['pronti', 3], ['pronti', 2], ['pronti', 1]]);
    expect(beats.slice(3).map((b) => [b.rep, b.phase, b.left, b.first])).toEqual([
      [1, 'discesa', 3, true], [1, 'discesa', 2, false], [1, 'discesa', 1, false],
      [1, 'fermo', 1, true], [1, 'salita', 1, true], [2, 'discesa', 3, true]
    ]);
  });
  it('senza fermo la fase si salta', () => {
    const tempo = { down: 1, hold: 0, up: 1 };
    expect(beatAt(COUNT_IN + 1, tempo).phase).toBe('salita');
    expect(repSeconds(tempo)).toBe(2);
  });
  it('valori salvati fuori misura rientrano nei limiti', () => {
    expect(tempoText(normalizeTempo({ down: 99, hold: -1, up: 'x' }))).toBe('8-0-1');
  });
});

const bench = { id: 'panca', name: 'Bench', primaryMuscles: ['chest'], secondaryMuscles: ['triceps'] } as unknown as LibraryExercise;
const entry = (o: Partial<SetEntry> = {}) => ({ exerciseId: 'e1', exerciseName: 'Panca piana', setNumber: 1, weightKg: 100, reps: 5, ...o }) as SetEntry;
const session = (date: string, sets: SetEntry[]) => ({ id: date, date, sets, totalVolumeKg: 500 * sets.length, durationMinutes: 60 }) as unknown as WorkoutSession;
const program = { days: [{ exercises: [{ id: 'e1', name: 'Panca piana', libraryId: 'panca' }] }] } as unknown as WorkoutProgram;

describe('Ferro Plus: statistiche avanzate', () => {
  it('una serie vale 1 per il muscolo principale e mezza per il secondario', () => {
    const { muscles, unknown } = muscleTotals([session('2026-12-20', [entry(), entry({ exerciseId: 'x', exerciseName: 'Zzz' })])], exerciseLookup(program, [bench]));
    expect(muscles.map((m) => [m.muscle, m.sets, m.volume])).toEqual([['chest', 1, 500], ['triceps', 0.5, 0]]);
    expect(unknown).toBe(1);
  });
  it('i due lati contano una serie sola, il cardio nessuna', () => {
    const s = session('2026-12-20', [entry({ side: 'sx' }), entry({ side: 'dx' }), entry({ weightKg: 0, reps: 0, durationSec: 600 })]);
    expect(muscleTotals([s], exerciseLookup(program, [bench])).muscles[0]).toMatchObject({ muscle: 'chest', sets: 1 });
  });
  it('periodi: oggi compreso, i giorni prima nel confronto, il futuro escluso', () => {
    const list = ['2026-12-26', '2026-12-25', '2026-11-28', '2026-11-27', '2026-10-31', '2026-10-30'].map((d) => session(d, [entry()]));
    const { current, previous } = splitPeriods(list, 28, '2026-12-25');
    expect(current.map((s) => s.date)).toEqual(['2026-12-25', '2026-11-28']);
    expect(previous.map((s) => s.date)).toEqual(['2026-11-27', '2026-10-31']);
    expect(periodTotals(current)).toEqual({ sessions: 2, sets: 2, volume: 1000, minutes: 120 });
  });
  it('differenza in percento: niente numero senza un prima', () => {
    expect(changePercent(12, 10)).toBe(20);
    expect(changePercent(12, 0)).toBeNull();
  });
  it('previsione: segue la retta, ma mai oltre il 10%', () => {
    const steady = [['2026-11-27', 100], ['2026-12-04', 101], ['2026-12-11', 102], ['2026-12-18', 103], ['2026-12-25', 104]].map(([date, value]) => ({ date: String(date), value: Number(value) }));
    expect(forecastMax(steady, '2026-12-25')).toEqual({ now: 104, next: 108, weeks: 4 });
    const steep = steady.map((p, i) => ({ ...p, value: 100 + i * 20 }));
    expect(forecastMax(steep, '2026-12-25')).toMatchObject({ now: 180, next: 198 });
    expect(forecastMax(steady.slice(0, 3), '2026-12-25')).toBeNull(); // pochi punti
    expect(forecastMax(steady, '2027-02-10')).toBeNull(); // fermo da più di un mese
  });
  it('carico per ripetizioni: scende con le ripetizioni, a passi di mezzo chilo', () => {
    const loads = [1, 3, 5, 8, 10, 12].map((r) => loadForReps(100, r));
    expect(loads[0]).toBe(100);
    expect([...loads].sort((a, b) => b - a)).toEqual(loads);
    expect(loads.every((l) => Number.isInteger(l * 2))).toBe(true);
  });
});

describe('Ferro Plus: Non disturbare', () => {
  const now = 1_000_000_000;
  it('spento in partenza e con scelte sconosciute si torna alle predefinite', () => {
    expect(normalizeDnd(null)).toEqual(DEFAULT_DND);
    const p = normalizeDnd({ enabled: true, profiles: { pesi: { calls: 'marziani', messages: 'tutti' } } });
    expect(p.enabled).toBe(true);
    expect(p.profiles.pesi).toEqual({ ...DEFAULT_DND.profiles.pesi, messages: 'tutti' });
  });
  it('allenamento in corso: acceso al massimo 4 ore', () => {
    const workout = { profile: 'pesi' as const, startedAt: now };
    expect(dndTarget({ workout, lessonUntil: 0 }, true, now)).toEqual({ profile: 'pesi', until: now + MAX_WORKOUT_MS });
    expect(dndTarget({ workout, lessonUntil: 0 }, true, now + MAX_WORKOUT_MS)).toBeNull();
    expect(dndTarget({ workout, lessonUntil: 0 }, false, now)).toBeNull();
  });
  it('l’allenamento vince sulla lezione; finito, torna la lezione', () => {
    const lessonUntil = now + 1000;
    expect(dndTarget({ workout: { profile: 'cardio', startedAt: now }, lessonUntil }, true, now)?.profile).toBe('cardio');
    expect(dndTarget({ workout: null, lessonUntil }, true, now)).toEqual({ profile: 'lezioni', until: lessonUntil });
    expect(dndTarget({ workout: null, lessonUntil }, true, lessonUntil)).toBeNull();
  });
  it('profilo del giorno', () => {
    const day = (...names: string[]) => ({ exercises: names.map((name) => ({ name })) }) as unknown as ProgramDay;
    expect(profileForDay(day('Panca piana', 'Squat'))).toBe('pesi');
    expect(profileForDay(day())).toBe('pesi');
  });
});

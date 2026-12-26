import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { applyCommands, workoutModel, type WorkoutCommand, type WorkoutModel } from '../workoutModel';
import { buildDraft, isValidDraft, type WorkoutDraft } from '../../components/workout/draft';
import type { ProgramDay } from '../../types';

interface Case {
  name: string;
  model: WorkoutModel;
  commands: WorkoutCommand[];
  expect: Pick<WorkoutModel, 'ei' | 'si' | 'started' | 'endAt' | 'restSec' | 'finishAt' | 'ack'> & { sets?: Record<string, number[][]>; secs?: Record<string, number[]> };
}
/** Gli stessi casi li prova WorkoutModelTest.java sulla versione Java (notifica e orologio). */
const cases = JSON.parse(readFileSync('native/android/shared/src/test/resources/workout-cases.json', 'utf8')) as Case[];

const dayOf = (m: WorkoutModel): ProgramDay => ({
  id: 'd', title: 'Giorno A',
  exercises: m.ex.map((e) => ({ id: e.id, name: e.name, sectionType: 'progressione', restTimeSec: e.rest, weeks: { 1: e.rx } }))
});
const draftOf = (m: WorkoutModel): WorkoutDraft => ({
  dayId: 'd', week: 1, run: m.run, startedAt: m.started || null, exIndex: m.ei, setIndex: m.si, hr: { sum: 0, count: 0, max: 0 },
  sets: Object.fromEntries(m.ex.map((e) => [e.id, e.sets.map((s) => ({ weightKg: s.w, reps: s.r, completed: s.c, ...(s.s ? { durationSec: s.s } : {}) }))]))
});

describe('comandi da notifica e orologio', () => {
  it.each(cases.map((c) => [c.name, c] as const))('%s', (_, c) => {
    const { draft, rest } = applyCommands(draftOf(c.model), dayOf(c.model), c.commands);
    const e = c.expect;
    expect({ ei: draft.exIndex, si: draft.setIndex, started: draft.startedAt ?? 0, finishAt: draft.finishAt ?? 0, ack: draft.cmds ?? [] })
      .toEqual({ ei: e.ei, si: e.si, started: e.started, finishAt: e.finishAt, ack: e.ack });
    expect(rest ?? { endAt: c.model.endAt, seconds: c.model.restSec }).toEqual({ endAt: e.endAt, seconds: e.restSec });
    for (const [id, sets] of Object.entries(e.sets ?? {})) expect(draft.sets[id].map((s) => [s.weightKg, s.reps, Number(s.completed)])).toEqual(sets);
    for (const [id, secs] of Object.entries(e.secs ?? {})) expect(draft.sets[id].map((s) => s.durationSec)).toEqual(secs);
    expect(isValidDraft(JSON.parse(JSON.stringify(draft)))).toBe(true);
  });

  it('i tipi di riga nei casi sono quelli che legge la scheda', () => {
    const m = cases[0].model;
    const out = workoutModel({ day: dayOf(m), draft: draftOf(m), restEndAt: 0, restSec: 0, alert: true, watchHr: false });
    expect(out.ex.map((e) => e.kind)).toEqual(m.ex.map((e) => e.kind));
    expect(out.ex.map((e) => e.sets.map((s) => s.l))).toEqual(m.ex.map((e) => e.sets.map((s) => s.l)));
  });

  it('il battito dell\'orologio entra con «Termina», se è più completo', () => {
    const m = { ...cases[0].model, started: 5 };
    const cmd = { id: 'f', run: 'w1', t: 'finish' as const, at: 9000, hr: { sum: 1200, count: 10, max: 140 } };
    expect(applyCommands(draftOf(m), dayOf(m), [cmd]).draft.hr).toEqual(cmd.hr);
    const strap = { ...draftOf(m), hr: { sum: 5000, count: 50, max: 150 } };
    expect(applyCommands(strap, dayOf(m), [cmd]).draft.hr).toEqual(strap.hr);
  });
});

describe('modello per notifica e orologio', () => {
  const day = dayOf(cases[0].model);
  const input = { day, draft: { ...buildDraft(day, 1, []), run: 'w1' }, restSec: 90, alert: true, watchHr: false };
  it('recupero in corso: ora di fine; recupero passato: niente avviso', () => {
    const end = Date.now() + 60_000;
    expect(workoutModel({ ...input, restEndAt: end })).toMatchObject({ endAt: end, restSec: 90, day: 'Giorno A', started: 0 });
    expect(workoutModel({ ...input, restEndAt: Date.now() - 1000 })).toMatchObject({ endAt: 0, restSec: 0 });
  });
  it('per lato i due lati hanno lo stesso numero di serie', () => {
    const draft = { ...input.draft, sets: { ...input.draft.sets, a: [{ weightKg: 20, reps: 8, completed: true, side: 'sx' as const }, { weightKg: 20, reps: 8, completed: false, side: 'dx' as const }] } };
    expect(workoutModel({ ...input, draft, restEndAt: 0 }).ex[0].sets.map((s) => [s.n, s.l])).toEqual([[0, 'serie 1 di 1 · Sx'], [0, 'serie 1 di 1 · Dx']]);
  });
  it('sta nel limite di 100 KB dei dati verso l\'orologio, anche con una scheda lunga', () => {
    const big: ProgramDay = { ...day, exercises: Array.from({ length: 20 }, (_, i) => ({ ...day.exercises[0], id: `e${i}`, weeks: { 1: '10X10' } })) };
    const draft = { ...buildDraft(big, 1, []), run: 'w1', cmds: Array.from({ length: 60 }, (_, i) => `mabcdefg-${i}abc`) };
    expect(new TextEncoder().encode(JSON.stringify(workoutModel({ ...input, day: big, draft, restEndAt: 0 }))).length).toBeLessThan(60_000);
  });
});

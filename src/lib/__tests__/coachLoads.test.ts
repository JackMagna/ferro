import { describe, expect, it } from 'vitest';
import { columnLoad } from '../load';
import { coachLoadLabel, describeExercisePrescription, exercisePrescription, parsePrescription } from '../prescription';
import { parseCoachSheet } from '../coachSheet';
import { programFingerprint } from '../programDiff';
import { planAnnotations } from '../sheetWrite';
import { buildDraft } from '../../components/workout/draft';
import { normalizeProgram } from '../../services/normalize';
import type { ProgramDay, WorkoutSession } from '../../types';
import { SHEETS } from './sheetFormats';

/**
 * Il carico che il coach scrive fuori dalla cella della prescrizione: colonna «CARICO» o «KG»,
 * una per settimana o una sola, riga «CARICO» sotto l'esercizio, tabella «Esercizio | Serie | Ripetizioni | Carico».
 * Fogli inventati (il repo è pubblico).
 */
const exercises = (rows: string[][]) => parseCoachSheet(rows, 'Prova').program.days.flatMap((d) => d.exercises);
const weightsOf = (day: ProgramDay, week = 1, sessions: WorkoutSession[] = []) =>
  Object.fromEntries(day.exercises.map((e) => [e.name, buildDraft(day, week, sessions).sets[e.id].map((s) => s.weightKg)]));

describe('carico scritto nella cella, dopo serie e ripetizioni', () => {
  it.each([
    ['4x8 60', [60]],
    ['4x8 (60)', [60]],
    ['4X8 (62,5)', [62.5]],
    ['4x8-10 70', [70]],
    ['3x10 - 40', [40]]
  ])('«%s»', (text, kg) => {
    const p = parsePrescription(text);
    expect(p.understood).toBe(true);
    expect(p.load?.kg).toEqual(kg);
  });
  it('non scambia forbici, recuperi e piramidi per un carico', () => {
    expect(parsePrescription('4x8 - 10').load).toBeUndefined();
    expect(parsePrescription('4x8-10').load).toBeUndefined();
    expect(parsePrescription('4x8 90"').load).toBeUndefined();
    expect(parsePrescription("4x8 2'").load).toBeUndefined();
    expect(parsePrescription('4x8 rec 90').load).toBeUndefined();
    expect(parsePrescription('4x8 @80%').load).toBeUndefined();
    expect(parsePrescription('10/8/6').load).toBeUndefined();
  });
});

describe('testo della colonna «CARICO»', () => {
  it.each([
    ['60', { kg: [60] }],
    ['60 kg', { kg: [60] }],
    ['62,5', { kg: [62.5] }],
    ['60/65/70', { kg: [60, 65, 70] }],
    ['20-24', { kg: [20], kgMax: 24 }],
    ['+2,5', { addKg: 2.5 }],
    ['+5', { addKg: 5 }],
    ['-5 kg', { addKg: -5 }],
    ['manubri da 12', { kg: [12], perSide: true }],
    ['corpo libero', { bodyweight: true }],
    ['piastra 7', { machine: 7 }]
  ])('«%s»', (text, load) => {
    expect(columnLoad(text)).toEqual(load);
  });
  it('testo che non è un carico', () => {
    expect(columnLoad('')).toBeUndefined();
    expect(columnLoad('a sensazione')).toBeUndefined();
    expect(columnLoad('70%')).toBeUndefined(); // la percentuale la prende exercisePrescription
    expect(columnLoad('9999')).toBeUndefined();
  });
});

describe('scheda a settimane con la colonna del carico', () => {
  it('una colonna «CARICO» per ogni settimana', () => {
    const ex = exercises([
      ['GIORNO 1', 'NOTE', '1 SETT.', 'CARICO', '2 SETT.', 'CARICO'],
      ['PANCA PIANA', '', '4x8', '60', '4x6', '65'],
      ['SQUAT', 'lento', '5x5', '80 kg', '5x5', ''],
      ['CRUNCH', '', '3xMAX', '', '3xMAX', '']
    ]);
    expect(ex.map((e) => e.name)).toEqual(['Panca piana', 'Squat', 'Crunch']);
    expect(ex[0].weeks).toEqual({ 1: '4x8', 2: '4x6' });
    expect(ex[0].coachLoads).toEqual({ 1: '60', 2: '65' });
    expect(ex[1].coachLoads).toEqual({ 1: '80 kg' });
    expect(ex[2].coachLoads).toBeUndefined();
    // le settimane restano due: «CARICO» non è una settimana in più
    expect(parseCoachSheet([['GIORNO 1', '1 SETT.', 'CARICO', '2 SETT.', 'CARICO'], ['PANCA', '4x8', '60', '4x6', '65']]).program.totalWeeks).toBe(2);
  });
  it('una sola colonna «KG» vale per tutte le settimane', () => {
    const ex = exercises([['GIORNO 1', 'KG', '1 SETT.', '2 SETT.', '3 SETT.'], ['PANCA', '60', '4x8', '4x8', '4x6']]);
    expect(ex[0].coachLoads).toEqual({ 1: '60', 2: '60', 3: '60' });
    const ex2 = exercises([['GIORNO 1', '1 SETT.', '2 SETT.', 'CARICO (kg)'], ['PANCA', '4x8', '4x6', '62,5']]);
    expect(ex2[0].coachLoads).toEqual({ 1: '62,5', 2: '62,5' });
  });
  it('colonne «CARICO 1 SETT.», «CARICO 2 SETT.» con la settimana scritta', () => {
    const rows = [['GIORNO 1', '1 SETT.', '2 SETT.', 'CARICO 1 SETT.', 'CARICO 2 SETT.'], ['PANCA', '4x8', '4x6', '60', '65']];
    const { program } = parseCoachSheet(rows);
    expect(program.totalWeeks).toBe(2);
    expect(program.source?.weekCols).toEqual({ 1: 1, 2: 2 });
    expect(program.days[0].exercises[0].coachLoads).toEqual({ 1: '60', 2: '65' });
  });
  it('riga «CARICO» sotto l\'esercizio', () => {
    const ex = exercises([
      ['GIORNO 1', 'NOTE', '1 SETT.', '2 SETT.'],
      ['PANCA PIANA', '', '4x8', '4x6'],
      ['CARICO', '', '60', '65'],
      ['PESO MORTO', '', '3x5', '3x5'],
      ['KG', '', '100', '105']
    ]);
    expect(ex.map((e) => e.name)).toEqual(['Panca piana', 'Peso morto']); // «Peso morto» resta un esercizio
    expect(ex[0].coachLoads).toEqual({ 1: '60', 2: '65' });
    expect(ex[1].coachLoads).toEqual({ 1: '100', 2: '105' });
  });
  it('anche sotto una sezione con le prescrizioni nell\'intestazione', () => {
    const ex = exercises([
      ['GIORNO 1', '1 SETT.', 'KG', '2 SETT.', 'KG'],
      ["SERIE X REP RIP. 2'", '3X8', '', '3X6', ''],
      ['PANCA', '', '60', '', '65']
    ]);
    expect(ex[0]).toMatchObject({ weeks: { 1: '3X8', 2: '3X6' }, cellMode: 'loads', coachLoads: { 1: '60', 2: '65' } });
  });
  it('le schede di oggi senza colonna del carico non cambiano', () => {
    for (const s of SHEETS.filter((x) => x.today)) {
      for (const e of exercises(s.rows)) expect(e.coachLoads).toBeUndefined();
    }
  });
});

describe('il carico della colonna arriva in allenamento', () => {
  const rows = [
    ['GIORNO 1', 'NOTE', '1 SETT.', 'CARICO', '2 SETT.', 'CARICO'],
    ['PANCA PIANA', '', '4x8', '60', '4x6', '65'],
    ['SQUAT', '', '5x5 90kg', '80', '5x5', '+5'],
    ['STACCO', '', '3x5', '70%', '3x5', ''],
    ['CRUNCH', '', '3x15', 'corpo libero', '3x15', '']
  ];
  const day = parseCoachSheet(rows).program.days[0];
  const last = (kg: number): WorkoutSession => ({
    id: 's1', date: '2026-12-01', startedAt: 1, endedAt: 2, dayId: day.id, dayTitle: day.title, weekNumber: 1,
    durationMinutes: 50, totalVolumeKg: 0,
    sets: [0, 1, 2, 3, 4].map((i) => ({ exerciseId: day.exercises[1].id, exerciseName: 'Squat', setIndex: i, weightKg: kg, reps: 5 }))
  });

  it('propone il peso del coach, anche con lo storico', () => {
    expect(weightsOf(day, 1)).toMatchObject({ 'Panca piana': [60, 60, 60, 60], Crunch: [0, 0, 0] });
    expect(weightsOf(day, 2)['Panca piana']).toEqual([65, 65, 65, 65]);
    expect(weightsOf(day, 1, [last(75)])['Panca piana']).toEqual([60, 60, 60, 60]);
  });
  it('il carico scritto nella cella della settimana vince sulla colonna', () => {
    expect(weightsOf(day, 1).Squat).toEqual([90, 90, 90, 90, 90]);
  });
  it('«+5» nella colonna si aggiunge all\'ultima volta', () => {
    expect(weightsOf(day, 2, [last(80)]).Squat).toEqual([85, 85, 85, 85, 85]);
  });
  it('la percentuale va sul massimale', () => {
    expect(exercisePrescription(day.exercises[2], 1)).toMatchObject({ percent: 70, reps: [5, 5, 5] });
  });
  it('si vede nella scheda e nella descrizione', () => {
    expect(coachLoadLabel(day.exercises[0], 1)).toBe('60 kg');
    expect(coachLoadLabel(day.exercises[2], 1)).toBe('70%');
    expect(coachLoadLabel(day.exercises[0], 3)).toBe('');
    expect(describeExercisePrescription(day.exercises[0], 2)).toBe('4 × 6 65 kg');
  });
  it('si salva e si rilegge', () => {
    const program = parseCoachSheet(rows).program;
    const back = normalizeProgram(JSON.parse(JSON.stringify(program)));
    expect(back?.days[0].exercises[0].coachLoads).toEqual({ 1: '60', 2: '65' });
  });
  it('se il coach cambia solo il carico, Ferro se ne accorge', () => {
    const changed = rows.map((r) => [...r]);
    changed[1][3] = '62,5';
    expect(programFingerprint(parseCoachSheet(changed).program)).not.toBe(programFingerprint(parseCoachSheet(rows).program));
  });
  it('i pesi fatti si scrivono ancora nella cella della settimana, non nella colonna del carico', () => {
    const program = parseCoachSheet(rows, 'Scheda').program;
    const session: WorkoutSession = {
      id: 's2', date: '2026-12-02', startedAt: 1, endedAt: 2, dayId: day.id, dayTitle: day.title, weekNumber: 2,
      durationMinutes: 50, totalVolumeKg: 0,
      sets: [{ exerciseId: day.exercises[0].id, exerciseName: 'Panca piana', setIndex: 0, weightKg: 65, reps: 6 }]
    };
    expect(planAnnotations(program, session).map((p) => [p.a1, p.value])).toEqual([['E2', '4x6 · 65 kg']]);
  });
});

describe('scheda a tabella: Esercizio, Serie, Ripetizioni, Recupero, Carico', () => {
  it('legge esercizi, serie, recupero, carico e note', () => {
    const s = SHEETS.find((x) => x.name.startsWith('tabella classica'))!;
    const { program, warnings } = parseCoachSheet(s.rows, 'Prova');
    expect(warnings).toEqual([]);
    expect(program.totalWeeks).toBe(1);
    expect(program.days.map((d) => d.title)).toEqual(['Scheda a']);
    const [panca, lat] = program.days[0].exercises;
    expect(panca).toMatchObject({ name: 'Panca piana', weeks: { 1: '4x8' }, restTimeSec: 90, coachLoads: { 1: '60 kg' } });
    expect(lat).toMatchObject({ name: 'Lat machine', weeks: { 1: '3x10' }, restTimeSec: 60, note: 'presa larga' });
    expect(lat.coachLoads).toBeUndefined();
    expect(weightsOf(program.days[0])['Panca piana']).toEqual([60, 60, 60, 60]);
  });
  it('più giorni, «Serie x rip», recupero in minuti e carichi diversi per serie', () => {
    const { program } = parseCoachSheet([
      ['SCHEDA MASSA', '', '', ''],
      ['Coach Mario Rossi'],
      [''],
      ['GIORNO A - PETTO', '', '', ''],
      ['Esercizio', 'Serie x rip', 'Rec.', 'Kg'],
      ['Panca piana', '4x8-10', "2'", '60/65/70/75'],
      ['Croci ai cavi', '3x12', '60"', '15'],
      [''],
      ['GIORNO B - GAMBE'],
      ['Esercizio', 'Serie x rip', 'Rec.', 'Kg'],
      ['Squat', '5x5', "3'", '+2,5'],
      ['Plank', '3xMAX', '60', 'corpo libero']
    ], 'Prova');
    expect(program.title).toBe('Scheda massa');
    expect(program.days.map((d) => d.title)).toEqual(['Giorno a - petto', 'Giorno b - gambe']);
    const [d1, d2] = program.days;
    expect(d1.exercises.map((e) => [e.name, e.weeks[1], e.restTimeSec, e.coachLoads?.[1]])).toEqual([
      ['Panca piana', '4x8-10', 120, '60/65/70/75'],
      ['Croci ai cavi', '3x12', 60, '15']
    ]);
    expect(d2.exercises.map((e) => [e.name, e.sectionType, e.restTimeSec])).toEqual([['Squat', 'progressione', 180], ['Plank', 'core', 60]]);
    expect(weightsOf(d1)['Panca piana']).toEqual([60, 65, 70, 75]);
    expect(weightsOf(d2).Plank).toEqual([0, 0, 0]);
  });
  it('il giorno nella prima cella dell\'intestazione e una sola settimana', () => {
    const s = SHEETS.find((x) => x.name.startsWith('una sola settimana'))!;
    const { program } = parseCoachSheet(s.rows, 'Prova');
    expect(program.days[0]).toMatchObject({ title: 'Giorno 1', exercises: [{ name: 'Panca', weeks: { 1: '4x8' }, restTimeSec: 90 }] });
  });
  it('serie e ripetizioni in colonne separate, anche con la piramide', () => {
    const { program } = parseCoachSheet([
      ['Allenamento 1'],
      ['Esercizio', 'Serie', 'Ripetizioni', 'Carico'],
      ['Panca', '3', '12/10/8', '50/55/60'],
      ['Rematore', '4', '8-10', '40']
    ]);
    expect(program.days[0].exercises.map((e) => e.weeks[1])).toEqual(['12/10/8', '4x8-10']);
    expect(weightsOf(program.days[0])).toEqual({ Panca: [50, 55, 60], Rematore: [40, 40, 40, 40] });
  });
  it('nel foglio a tabella Ferro non scrive (non sa dove)', () => {
    const { program } = parseCoachSheet([['Esercizio', 'Serie', 'Ripetizioni'], ['Panca', '4', '8']], 'Prova');
    expect(program.source).toMatchObject({ weekCols: {}, annotate: false });
    expect(program.days[0].exercises[0].sheetRow).toBeUndefined();
  });
  it('un foglio senza tabella né giorni dà ancora l\'errore di prima', () => {
    expect(() => parseCoachSheet([['Lista della spesa'], ['pane', 'latte']])).toThrow(/GIORNO 1/);
  });
});

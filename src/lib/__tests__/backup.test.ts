import { describe, expect, it } from 'vitest';
import { normalizeProgram } from '../../services/normalize';
import type { LocalData } from '../../services/localStore';
import {
  backupSummary, dataFingerprint, DEFAULT_PREFS, exportDue, firstActivityAt, isBackup, makeBackup, markExported, snapshotsToKeep, snooze
} from '../backup';

const DAY = 86_400_000;
const session = (id: string, startedAt: number) => ({
  id, date: new Date(startedAt).toISOString().slice(0, 10), startedAt, endedAt: startedAt + 3_600_000, dayId: 'a', dayTitle: 'A',
  weekNumber: 1, durationMinutes: 60, totalVolumeKg: 1000, sets: []
});
const data = (over: Partial<LocalData> = {}): LocalData => ({
  program: normalizeProgram(null), sessions: [], measurements: [], meals: [], dietPlan: null, spreadsheetId: '', savedMeals: [], water: {}, ...over
});

describe('file di backup', () => {
  it('ha lo stesso formato di «Esporta backup», con la data di creazione', () => {
    const b = makeBackup(data({ sessions: [session('s1', 1_700_000_000_000)] }), new Date('2026-12-04T10:00:00Z'));
    expect(b).toMatchObject({ app: 'irontrack', version: 2, exportedAt: '2026-12-04T10:00:00.000Z' });
    expect(b.sessions).toHaveLength(1);
    expect('consent' in b).toBe(false);
    expect(isBackup(JSON.parse(JSON.stringify(b)))).toBe(true);
  });

  it('riconosce anche i backup vecchi e rifiuta gli altri file', () => {
    expect(isBackup({ app: 'irontrack', version: 2, program: {} })).toBe(true);
    expect(isBackup({ app: 'ferro-scheda', program: {} })).toBe(false);
    expect(isBackup({ app: 'irontrack' })).toBe(false);
    expect(isBackup(null)).toBe(false);
    expect(isBackup('testo')).toBe(false);
  });

  it('riassume quanti dati contiene', () => {
    const s = backupSummary(data({ sessions: [session('s1', 1000), session('s2', 5000)] }));
    expect(s).toEqual({ sessions: 2, measurements: 0, meals: 0, lastWorkoutAt: 5000 });
    expect(backupSummary({ sessions: undefined, measurements: undefined, meals: undefined } as never).sessions).toBe(0);
  });

  it('l’impronta cambia con i dati, non con l’ora della copia', () => {
    const a = data({ sessions: [session('s1', 1000)] });
    expect(dataFingerprint(a)).toBe(dataFingerprint({ ...a }));
    expect(dataFingerprint(a)).not.toBe(dataFingerprint(data({ sessions: [session('s1', 2000)] })));
  });
});

describe('copie automatiche da tenere', () => {
  const days = (from: string, n: number) => Array.from({ length: n }, (_, i) => new Date(Date.parse(`${from}T00:00:00Z`) - i * DAY).toISOString().slice(0, 10));

  it('tiene tutto se le copie sono poche', () => {
    expect(snapshotsToKeep(['2026-12-04', '2026-12-01']).sort()).toEqual(['2026-12-01', '2026-12-04']);
  });

  it('tiene gli ultimi 7 giorni e poi una copia per settimana, per 4 settimane', () => {
    const keep = snapshotsToKeep(days('2026-12-04', 60));
    expect(keep.slice(0, 7)).toEqual(days('2026-12-04', 7));
    // 4/12/2026 è un venerdì: le ultime 7 copie coprono le settimane del 30/11 e del 23/11
    expect(keep.slice(7)).toEqual(['2026-11-22', '2026-11-15', '2026-11-08', '2026-11-01']);
  });

  it('non tocca le copie che non sono di un giorno', () => {
    expect(snapshotsToKeep([...days('2026-12-04', 20), 'prima-del-ripristino'])).toContain('prima-del-ripristino');
  });
});

describe('promemoria per salvare una copia fuori dal telefono', () => {
  const now = Date.parse('2026-12-04T10:00:00Z');

  it('compare dopo una settimana dal primo allenamento, se non è mai stata salvata una copia', () => {
    expect(exportDue(DEFAULT_PREFS, 'x', now - 8 * DAY, now)).toBe(true);
    expect(exportDue(DEFAULT_PREFS, 'x', now - 2 * DAY, now)).toBe(false);
    expect(exportDue(DEFAULT_PREFS, 'x', null, now)).toBe(false);
  });

  it('non compare se i dati sono quelli dell’ultima copia', () => {
    const p = markExported(DEFAULT_PREFS, 'x', now - 30 * DAY);
    expect(exportDue(p, 'x', now - 60 * DAY, now)).toBe(false);
    expect(exportDue(p, 'y', now - 60 * DAY, now)).toBe(true);
  });

  it('rispetta la frequenza scelta, «mai» e «più tardi»', () => {
    const p = markExported(DEFAULT_PREFS, 'x', now - 10 * DAY);
    expect(exportDue({ ...p, every: 30 }, 'y', null, now)).toBe(false);
    expect(exportDue({ ...p, every: 0 }, 'y', null, now)).toBe(false);
    const later = snooze(p, now);
    expect(exportDue(later, 'y', null, now + DAY)).toBe(false);
    expect(exportDue(later, 'y', null, now + 4 * DAY)).toBe(true);
  });

  it('il primo dato registrato fa partire il conto', () => {
    expect(firstActivityAt(data())).toBeNull();
    expect(firstActivityAt(data({ sessions: [session('s1', 5000), session('s2', 3000)] }))).toBe(3000);
  });
});

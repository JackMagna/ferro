import { describe, expect, it } from 'vitest';
import { changeTarget, computeGoals, newBadges, normalizeTargets, targetFor } from '../goals';

const s = (date: string, totalVolumeKg = 1000) => ({ date, totalVolumeKg });
const always = (target: number) => [{ from: '', target }];

// lunedì: 2026-12-07, 14, 21
describe('obiettivi', () => {
  it('settimane di fila: quella in corso non interrompe, ma conta solo da completa', () => {
    const past = [s('2026-12-07'), s('2026-12-09'), s('2026-12-14'), s('2026-12-20')];
    const open = computeGoals([...past, s('2026-12-22')], always(2), '2026-12-25');
    expect(open).toMatchObject({ streak: 2, best: 2, week: { monday: '2026-12-21', days: 1, target: 2 } });
    const done = computeGoals([...past, s('2026-12-22'), s('2026-12-25')], always(2), '2026-12-25');
    expect(done.streak).toBe(3);
    expect(done.earned).toMatchObject({ 'settimane-1': '2026-12-09', 'settimane-2': '2026-12-20' });
  });
  it('una settimana saltata azzera la serie, non la migliore né i badge', () => {
    const g = computeGoals([s('2026-11-30'), s('2026-12-07'), s('2026-12-21')], always(1), '2026-12-25');
    expect(g).toMatchObject({ streak: 1, best: 2 });
    expect(g.earned['settimane-2']).toBe('2026-12-07');
  });
  it('due sedute lo stesso giorno sono un giorno solo; le date future non contano', () => {
    const g = computeGoals([s('2026-12-22'), s('2026-12-22'), s('2026-12-26')], always(2), '2026-12-25');
    expect(g.week.days).toBe(1);
    expect(g.totals.allenamenti).toBe(2);
  });
  it('cambiare obiettivo non tocca le settimane passate', () => {
    const targets = changeTarget(always(1), 3, '2026-12-25');
    expect([targetFor(targets, '2026-12-14'), targetFor(targets, '2026-12-21'), targetFor(targets, '2027-01-04')]).toEqual([1, 3, 3]);
    expect(changeTarget(targets, 9, '2026-12-23')).toEqual([{ from: '', target: 1 }, { from: '2026-12-21', target: 7 }]);
    expect(computeGoals([s('2026-12-14'), s('2026-12-21')], targets, '2026-12-25').best).toBe(1);
  });
  it('volume e numero di allenamenti: il badge ha la data in cui si è arrivati', () => {
    const g = computeGoals([s('2026-12-22', 6000), s('2026-12-21', 6000)], always(3), '2026-12-25');
    expect(g.earned).toEqual({ 'allenamenti-1': '2026-12-21', 'volume-10000': '2026-12-22' });
  });
  it('si festeggia solo quello preso oggi e mai due volte', () => {
    const g = computeGoals([s('2026-12-07'), s('2026-12-14'), s('2026-12-25')], always(1), '2026-12-25');
    expect(newBadges(g, [], '2026-12-25').map((b) => b.id)).toEqual([]); // terza settimana: nessun badge
    const two = computeGoals([s('2026-12-14'), s('2026-12-25')], always(1), '2026-12-25');
    expect(newBadges(two, [], '2026-12-25').map((b) => b.id)).toEqual(['settimane-2']);
    expect(newBadges(two, ['settimane-2'], '2026-12-25')).toEqual([]);
  });
  it('nessun allenamento e dati rovinati', () => {
    expect(computeGoals([], [], '2026-12-25')).toMatchObject({ streak: 0, best: 0, earned: {} });
    expect(normalizeTargets([{ from: 1 }, null, { from: '', target: 99 }])).toEqual([{ from: '', target: 7 }]);
  });
});

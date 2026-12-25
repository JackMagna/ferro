import { useEffect, useMemo, useSyncExternalStore } from 'react';
import type { WorkoutProgram, WorkoutSession } from '../types';
import { computeGoals, ensureTarget, getTargets, subscribeTargets } from '../lib/goals';
import { todayISO } from '../lib/ids';

/** Settimana in corso, settimane di fila e badge, ricavati dagli allenamenti salvati. */
export function useGoals(program: WorkoutProgram, sessions: WorkoutSession[]) {
  const targets = useSyncExternalStore(subscribeTargets, getTargets);
  const days = program.days.length;
  useEffect(() => {
    // la scheda può arrivare dal cloud dopo il primo disegno: si aspetta che ci sia
    if (days) ensureTarget(days);
  }, [days]);
  const today = todayISO();
  const state = useMemo(() => computeGoals(sessions, targets, today), [sessions, targets, today]);
  return { state, targets, today };
}

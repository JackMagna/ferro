import type { WorkoutSession } from '../types';
import type { HeartRateSummary } from './healthMath';

/**
 * Battito importato da solo dopo l'allenamento, da Health Connect o da Google Health.
 * L'orologio passa i dati al telefono solo quando sincronizza, quindi appena finito l'allenamento spesso
 * non c'è niente, o c'è solo la prima parte: si riprova finché i dati non arrivano fino alla fine.
 */
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/** Allenamenti più vecchi di così non si cercano più da soli (resta «Importa frequenza» nello storico). */
const MAX_AGE = 7 * 24 * HOUR;
/** Dopo questo tempo si accetta anche una parte dei dati: forse l'orologio è stato tolto prima della fine. */
const ACCEPT_PARTIAL_AFTER = 12 * HOUR;
/** Quanto può mancare tra l'ultimo battito e la fine dell'allenamento. */
const TAIL = 5 * MINUTE;

type Timed = Pick<WorkoutSession, 'startedAt' | 'endedAt' | 'avgBpm' | 'importedFrom'>;

/** Allenamenti recenti ancora senza battito, dal più recente. */
export function sessionsWithoutHeartRate<T extends Timed>(sessions: T[], now: number): T[] {
  return sessions
    .filter((s) => !s.avgBpm && !s.importedFrom && s.endedAt <= now && now - s.endedAt < MAX_AGE && s.endedAt - s.startedAt >= 5 * MINUTE)
    .sort((a, b) => b.endedAt - a.endedAt);
}

/** Attesa prima di cercare di nuovo: breve il primo giorno, poi ogni 6 ore. */
export const heartRateRetryDelay = (s: Pick<Timed, 'endedAt'>, now: number) => (now - s.endedAt < 24 * HOUR ? 5 * MINUTE : 6 * HOUR);

/** I battiti letti coprono l'allenamento fino alla fine (o è passato troppo tempo per aspettarne altri)? */
export const heartRateIsComplete = (s: Pick<Timed, 'endedAt'>, hr: HeartRateSummary, now: number) =>
  hr.last === undefined || hr.last >= s.endedAt - TAIL || now - s.endedAt > ACCEPT_PARTIAL_AFTER;

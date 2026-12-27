import { useEffect, useState } from 'react';
import { beatAt, COUNT_IN, getTempo, saveTempo, TEMPO_LIMITS, tempoText, type Phase, type Tempo } from '../../lib/metronome';
import { metronomeBeat, unlockAudio } from '../../lib/sound';
import { haptic } from '../../services/haptics';
import { useWakeLock } from '../../hooks/useWakeLock';
import { Minus, Pause, Play, Plus } from '../ui/icons';
import { Button } from '../ui/Button';
import { t } from '../../lib/i18n';

interface Props {
  exerciseName: string;
  /** cambia quando si completa o si cambia serie: il metronomo si ferma */
  setKey: string;
}

const PHASE: Record<Phase | 'pronti', string> = { pronti: t('Pronti'), discesa: t('Scendi'), fermo: t('Fermo'), salita: t('Sali') };
const FIELDS: { id: keyof Tempo; label: string }[] = [
  { id: 'down', label: t('Discesa') },
  { id: 'hold', label: t('Fermo') },
  { id: 'up', label: t('Salita') }
];
/** I battiti si prenotano con un po' di anticipo sull'orologio audio: il ritmo non trema se la pagina è occupata. */
const AHEAD_MS = 250;

/** Metronomo per il ritmo delle ripetizioni (Ferro Plus). Il ritmo scelto resta legato all'esercizio. */
export function Metronome({ exerciseName, setKey }: Props) {
  const [open, setOpen] = useState(false);
  const [tempo, setTempo] = useState(() => getTempo(exerciseName));
  const [running, setRunning] = useState(false);
  const [second, setSecond] = useState(0);
  useWakeLock(running);

  useEffect(() => {
    setRunning(false);
  }, [setKey]);

  useEffect(() => {
    if (!running) return;
    const startAt = performance.now() + 100;
    let next = 0;
    const step = () => {
      const elapsed = performance.now() - startAt;
      const current = Math.max(0, Math.floor(elapsed / 1000));
      // pagina rimasta ferma (telefono bloccato): si riparte dal battito giusto, senza recuperare quelli persi
      if (next < current) next = current;
      if (next * 1000 - elapsed < AHEAD_MS) {
        const b = beatAt(next, tempo);
        const newRep = b.phase === 'discesa' && b.first;
        metronomeBeat(newRep ? 'inizio' : b.first ? 'fase' : 'conta', Math.max(0, (next * 1000 - elapsed) / 1000));
        if (newRep) haptic('beat');
        next++;
      }
      setSecond(current);
    };
    step();
    const timer = setInterval(step, 100);
    return () => clearInterval(timer);
  }, [running, tempo]);

  const change = (id: keyof Tempo, by: number) => {
    const [min, max] = TEMPO_LIMITS[id];
    const next = { ...tempo, [id]: Math.min(max, Math.max(min, tempo[id] + by)) };
    setRunning(false);
    setTempo(next);
    saveTempo(exerciseName, next);
  };
  const toggle = () => {
    unlockAudio();
    setSecond(0);
    setRunning((r) => !r);
  };

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="-mt-2 block h-11 text-sm font-semibold text-muted hover:text-chalk">
        {t('Metronomo {ritmo}', { ritmo: tempoText(tempo) })}
      </button>
    );
  }

  const beat = beatAt(second, tempo);
  return (
    <section className="space-y-3 rounded-2xl border border-line bg-panel p-3" aria-label={t('Metronomo')}>
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1" aria-live="off">
          <p className="text-sm text-muted">
            {!running ? t('Metronomo') : beat.phase === 'pronti' ? PHASE.pronti : `${t('Ripetizione {n}', { n: beat.rep })} · ${PHASE[beat.phase]}`}
          </p>
          <p className={`num-live font-display text-3xl font-bold leading-none ${running && second >= COUNT_IN && beat.phase === 'discesa' ? 'text-plate' : ''}`}>
            {running ? beat.left : tempoText(tempo)}
          </p>
        </div>
        <Button variant={running ? 'secondary' : 'primary'} icon={running ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />} onClick={toggle}>
          {running ? t('Ferma') : t('Avvia')}
        </Button>
        <button type="button" className="h-11 text-sm font-semibold text-muted hover:text-chalk" onClick={() => { setRunning(false); setOpen(false); }}>{t('Chiudi')}</button>
      </div>
      <div className="grid grid-cols-3 gap-2">
        {FIELDS.map((f) => (
          <div key={f.id} role="group" aria-label={t('{fase} in secondi', { fase: f.label })} className="rounded-xl bg-ink p-1 text-center">
            <span className="block pt-1 text-sm text-muted">{f.label}</span>
            <div className="flex items-center justify-between">
              <button type="button" className="inline-flex h-11 w-9 items-center justify-center rounded-lg text-muted hover:text-chalk disabled:opacity-40" disabled={tempo[f.id] <= TEMPO_LIMITS[f.id][0]} onClick={() => change(f.id, -1)} aria-label={t('{fase}: un secondo in meno', { fase: f.label })}>
                <Minus className="h-4 w-4" />
              </button>
              <span className="font-semibold tabular-nums" aria-live="polite">{tempo[f.id]}&nbsp;s</span>
              <button type="button" className="inline-flex h-11 w-9 items-center justify-center rounded-lg text-muted hover:text-chalk disabled:opacity-40" disabled={tempo[f.id] >= TEMPO_LIMITS[f.id][1]} onClick={() => change(f.id, 1)} aria-label={t('{fase}: un secondo in più', { fase: f.label })}>
                <Plus className="h-4 w-4" />
              </button>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

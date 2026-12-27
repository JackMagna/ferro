import { useEffect, useState } from 'react';
import type { WorkoutProgram, WorkoutSession } from '../../types';
import { markSeen, newBadges, seenBadges, type Badge } from '../../lib/goals';
import { useGoals } from '../../hooks/useGoals';
import { sound } from '../../lib/sound';
import { haptic } from '../../services/haptics';
import { Button } from '../ui/Button';
import { Sheet } from '../ui/Sheet';
import { BadgeTile } from './BadgeTile';
import { t } from '../../lib/i18n';

/** Fa comparire i badge appena presi (Ferro Plus), uno alla volta, dopo «Salva allenamento». */
export function BadgeCelebration({ program, sessions, onOpenGoals }: { program: WorkoutProgram; sessions: WorkoutSession[]; onOpenGoals: () => void }) {
  const { state, today } = useGoals(program, sessions);
  const [queue, setQueue] = useState<Badge[]>([]);

  useEffect(() => {
    const fresh = newBadges(state, seenBadges(), today);
    if (!fresh.length) return;
    markSeen(fresh.map((b) => b.id));
    setQueue((q) => [...q, ...fresh]);
  }, [state, today]);

  const current = queue[0];
  useEffect(() => {
    if (!current) return;
    sound.badge();
    haptic('badge');
  }, [current]);

  if (!current) return null;
  const close = () => setQueue((q) => q.slice(1));
  return (
    <Sheet
      open
      onClose={close}
      title={t('Nuovo badge')}
      footer={
        <div className="flex gap-2">
          <Button className="flex-1" onClick={() => { setQueue([]); onOpenGoals(); }}>{t('Vedi obiettivi')}</Button>
          <Button className="flex-1" variant="primary" onClick={close}>{queue.length > 1 ? t('Avanti') : t('Continua')}</Button>
        </div>
      }
    >
      <div key={current.id} className="flex flex-col items-center gap-4 py-6 text-center">
        <div className="badge-pop relative">
          <span className="badge-ring" aria-hidden="true" />
          <BadgeTile badge={current} earned size="lg" />
        </div>
        <div className="badge-text">
          <p className="font-display text-3xl font-bold">{t(current.label)}</p>
          <p className="mt-1 text-muted">
            {current.kind === 'settimane'
              ? current.goal === 1 ? t('Hai raggiunto il tuo obiettivo della settimana.') : t('Hai raggiunto il tuo obiettivo ogni settimana, senza saltarne una.')
              : current.kind === 'volume' ? t('È il peso che hai sollevato in tutto con Ferro.') : t('Ogni allenamento salvato conta.')}
          </p>
        </div>
      </div>
    </Sheet>
  );
}

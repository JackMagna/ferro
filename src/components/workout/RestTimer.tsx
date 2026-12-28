import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Minus, Plus, X } from '../ui/icons';
import { sound } from '../../lib/sound';
import { animate, animateSpring, EFFECTS_EASING, reducedMotion } from '../../lib/motion';
import { haptic } from '../../services/haptics';
import { RollingText } from '../ui/RollingText';
import { armLockAlarm, disarmLockAlarm, lockAlarmArmed, lockAlarmEnabled } from '../../lib/lockAlarm';
import { openExactAlarmSettings, workoutNoticeStatus } from '../../services/workoutNotice';
import { appPaused } from '../../services/appState';
import { t } from '../../lib/i18n';

interface Props {
  /** cambia a ogni serie completata: riavvia il timer */
  startKey: number;
  seconds: number;
  /** ora di fine (ms) decisa da chi avvia il recupero: la stessa di notifica e orologio */
  until: number;
  onClose: () => void;
  /** ora di fine (ms), anche dopo +30s / −15s: serve alla notifica dell'allenamento */
  onEnd?: (endAt: number) => void;
  /** solo i comandi: il conto lo mostra il riquadro del tema Caselle */
  controlsOnly?: boolean;
}

const fmt = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

/**
 * Timer di recupero basato sull'orario di fine, così resta preciso anche se
 * il telefono mette in pausa la pagina mentre è bloccato.
 */
export function RestTimer({ startKey, seconds, until, onClose, onEnd, controlsOnly }: Props) {
  const [startAt, setStartAt] = useState(until - seconds * 1000);
  const [endAt, setEndAt] = useState(until);
  const [now, setNow] = useState(Date.now());
  const done = useRef(false);
  const lastTick = useRef<number | null>(null);
  // App Android: se mancano i permessi, a schermo bloccato l'avviso non arriva (o arriva tardi) e va detto
  const [notice, setNotice] = useState<{ granted: boolean; exact: boolean } | null>(null);
  useEffect(() => {
    void workoutNoticeStatus().then(setNotice);
  }, [startKey]);
  const endRef = useRef(onEnd);
  endRef.current = onEnd;
  useEffect(() => {
    endRef.current?.(endAt);
  }, [endAt]);

  useEffect(() => {
    setStartAt(until - seconds * 1000);
    setEndAt(until);
    setNow(Date.now());
    done.current = false;
  }, [startKey, seconds, until]);

  // le cifre cambiano allo scoccare del secondo, non a un controllo ogni tanto: il conto è regolare
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const beat = () => {
      const t = Date.now();
      setNow(t);
      if (t < endAt) timer = setTimeout(beat, ((endAt - t) % 1000) || 1000);
    };
    beat();
    const onVisible = () => { if (document.visibilityState === 'visible') { clearTimeout(timer); beat(); } };
    document.addEventListener('visibilitychange', onVisible);
    return () => { clearTimeout(timer); document.removeEventListener('visibilitychange', onVisible); };
  }, [endAt]);

  // timer chiuso o allenamento finito: l'avviso a schermo bloccato non deve più suonare
  useEffect(() => {
    return () => {
      disarmLockAlarm();
    };
  }, []);
  /** +30 s / −15 s: nuova ora di fine, e l'avviso a schermo bloccato si rifà (siamo dentro il tocco) */
  const moveEnd = (next: (e: number) => number) => {
    const e = next(endAt);
    haptic('tick', 0.5);
    setEndAt(e);
    setNow(Date.now());
    if (lockAlarmEnabled()) armLockAlarm(e);
  };

  // Schermo acceso durante il recupero (dove il browser lo permette); si riprende se la pagina torna visibile.
  useEffect(() => {
    let lock: WakeLockSentinel | null = null;
    let active = true;
    const request = async () => {
      try {
        if (active && document.visibilityState === 'visible' && 'wakeLock' in navigator) lock = await navigator.wakeLock.request('screen');
      } catch {
        /* non concesso (batteria scarica, browser non supportato): il timer funziona lo stesso */
      }
    };
    void request();
    const onVisible = () => { if (document.visibilityState === 'visible') void request(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      active = false;
      document.removeEventListener('visibilitychange', onVisible);
      void lock?.release().catch(() => undefined);
    };
  }, [startKey]);

  const left = Math.max(0, Math.ceil((endAt - now) / 1000));
  const finished = left === 0;

  useEffect(() => {
    if (finished && !done.current) {
      done.current = true;
      // a schermo bloccato la pagina è ferma: allo sblocco non suona in ritardo (ci ha già pensato la notifica)
      // app coperta con lo schermo acceso (schermata di blocco): la pagina gira ancora, ma avvisa la notifica
      const byNotice = appPaused() && !!notice?.granted && notice.exact;
      if (Date.now() - endAt < 3000 && !byNotice) {
        // con l'avviso a schermo bloccato il segnale lo suona già il file audio
        if (!lockAlarmArmed()) sound.restOver();
        haptic('restOver');
        animateSpring(card.current, [{ scale: '0.94' }, { scale: '1' }], 'fast');
      }
    } else if (!finished && left <= 3 && lastTick.current !== left) {
      lastTick.current = left;
      if (!lockAlarmArmed()) sound.tick();
      haptic('countdown', (3 - left) / 2);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [finished, left]);

  // La barra è una sola animazione fino alla fine del recupero, non uno scatto a ogni controllo.
  // Dopo +30 s / −15 s scivola al nuovo punto e riparte da lì.
  const card = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const shownAt = useRef<number | null>(null);
  useLayoutEffect(() => {
    const el = bar.current;
    if (!el) return;
    const span = endAt - startAt;
    const at = (time: number) => (span > 0 ? Math.min(1, Math.max(0, (time - startAt) / span)) : 1);
    const t = Date.now();
    const remaining = Math.max(0, endAt - t);
    const from = shownAt.current ?? at(t);
    const slide = reducedMotion() ? 0 : Math.min(260, remaining);
    el.style.transform = 'scaleX(1)';
    const run = remaining > 0
      ? el.animate?.([
          { transform: `scaleX(${from})`, easing: EFFECTS_EASING },
          { transform: `scaleX(${at(t + slide)})`, offset: slide / remaining },
          { transform: 'scaleX(1)' }
        ], { duration: remaining })
      : undefined;
    return () => {
      const box = el.parentElement!.getBoundingClientRect().width;
      shownAt.current = box ? el.getBoundingClientRect().width / box : null;
      run?.cancel();
    };
  }, [startAt, endAt]);

  useLayoutEffect(() => {
    animateSpring(card.current, [{ transform: 'translateY(24px)', opacity: 0 }, { transform: 'none', opacity: 1 }]);
  }, []);
  const close = () => {
    const out = animate(card.current, [{ transform: 'none', opacity: 1 }, { transform: 'translateY(16px)', opacity: 0 }], { duration: 140, easing: EFFECTS_EASING, fill: 'forwards' });
    if (out) out.onfinish = onClose;
    else onClose();
  };

  const warnings = (
    <>
      {notice && !notice.granted && (
        <p className="border-t border-line px-4 py-2 text-xs text-muted">{t('Notifiche di Ferro disattivate: a schermo bloccato la fine del recupero non suona. Attivale nelle impostazioni di Android.')}</p>
      )}
      {notice?.granted && !notice.exact && (
        <p className="border-t border-line px-4 py-2 text-xs text-muted">
          {t("A schermo bloccato l'avviso può arrivare in ritardo.")}{' '}
          <button type="button" className="font-semibold text-plate underline" onClick={() => void openExactAlarmSettings()}>{t('Consenti «Sveglie e promemoria»')}</button>
        </p>
      )}
    </>
  );

  if (controlsOnly) {
    return (
      <div role="timer" aria-label={t('Recupero')}>
        <div ref={card}>
          <div className="cell-keys cell-keys-low">
            <button type="button" onClick={() => moveEnd((e) => Math.max(Date.now(), e - 15000))} aria-label={t('Togli 15 secondi')}>−15 s</button>
            <button type="button" onClick={() => moveEnd((e) => Math.max(Date.now(), e) + 30000)} aria-label={t('Aggiungi 30 secondi')}>+30 s</button>
            <button type="button" onClick={close} aria-label={t('Chiudi timer')}>{finished ? t('Chiudi') : t('Salta')}</button>
          </div>
          {warnings}
        </div>
      </div>
    );
  }

  return (
    <div role="timer" aria-live={finished ? 'assertive' : 'off'} className="mb-2">
      <div ref={card} className={`overflow-hidden rounded-2xl border shadow-2xl transition-colors duration-200 ${finished ? 'border-plate bg-plate-soft' : 'border-line bg-raised'}`}>
        <div className="h-1 bg-ink">
          <div ref={bar} className="h-full origin-left bg-plate" />
        </div>
        <div className="flex items-center gap-2 p-2 pl-4">
          <div className="min-w-0 flex-1">
            <p className="text-sm text-muted">{finished ? t('Recupero finito. Torna sotto.') : left <= 10 ? t('Preparati') : t('Recupero')}</p>
            <p className={`num-live font-display text-4xl font-bold leading-none ${finished || left <= 10 ? 'text-plate' : ''}`}><RollingText text={fmt(left)} value={left} /></p>
          </div>
          <button type="button" onClick={() => moveEnd((e) => Math.max(Date.now(), e - 15000))} aria-label={t('Togli 15 secondi')} className="inline-flex h-12 w-12 items-center justify-center rounded-xl bg-ink text-chalk">
            <Minus className="h-5 w-5" />
          </button>
          <button type="button" onClick={() => moveEnd((e) => Math.max(Date.now(), e) + 30000)} aria-label={t('Aggiungi 30 secondi')} className="inline-flex h-12 items-center gap-1 rounded-xl bg-ink px-3 font-semibold text-chalk">
            <Plus className="h-4 w-4" />30s
          </button>
          <button type="button" onClick={close} aria-label={t('Chiudi timer')} className="inline-flex h-12 w-12 items-center justify-center rounded-xl text-muted hover:text-chalk">
            <X className="h-5 w-5" />
          </button>
        </div>
        {warnings}
      </div>
    </div>
  );
}

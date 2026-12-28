import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { X } from './icons';
import { t } from '../../lib/i18n';
import { pushBack } from '../../lib/backStack';
import { animate, animateSpring, EFFECTS_EASING } from '../../lib/motion';

interface SheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  footer?: ReactNode;
  size?: 'md' | 'lg';
}

const CLOSE_MS = 180;
/** Dopo la chiusura il secondo colpo di un doppio tocco non deve finire su ciò che sta sotto. */
const SHIELD_MS = 300;

/** Pannello dal basso su telefono, finestra centrata su schermi grandi. Entra con una molla, esce in fretta. */
export function Sheet({ open, onClose, title, children, footer, size = 'md' }: SheetProps) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement as HTMLElement | null;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && closeRef.current();
    document.addEventListener('keydown', onKey);
    const removeBack = pushBack(() => closeRef.current());
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    panelRef.current?.focus();
    return () => {
      document.removeEventListener('keydown', onKey);
      removeBack();
      document.body.style.overflow = overflow;
      previous?.focus?.();
    };
  }, [open]);

  // In chiusura il pannello resta il tempo di uscire, con l'ultimo contenuto e senza ricevere tocchi.
  const [present, setPresent] = useState(open);
  if (open && !present) setPresent(true);
  const last = useRef({ title, children, footer });
  if (open) last.current = { title, children, footer };
  const shown = last.current;
  const backdropRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!present) return;
    const phone = !window.matchMedia('(min-width: 40rem)').matches;
    const away = phone ? 'translateY(100%)' : 'translateY(16px) scale(0.96)';
    const panel = panelRef.current;
    if (open) {
      const fade = animate(backdropRef.current, [{ opacity: 0 }, { opacity: 1 }], { duration: 200, easing: EFFECTS_EASING });
      const enter = animateSpring(panel, [{ transform: away, opacity: phone ? 1 : 0 }, { transform: 'none', opacity: 1 }]);
      return () => { fade?.cancel(); enter?.cancel(); };
    }
    const fade = animate(backdropRef.current, [{ opacity: 1 }, { opacity: 0 }], { duration: CLOSE_MS, easing: 'linear', fill: 'forwards' });
    const exit = animate(panel, [{ transform: 'none', opacity: 1 }, { transform: away, opacity: phone ? 1 : 0 }], { duration: CLOSE_MS, easing: 'cubic-bezier(0.3, 0, 0.8, 0.15)', fill: 'forwards' });
    const timer = setTimeout(() => setPresent(false), exit ? SHIELD_MS : 0);
    return () => { clearTimeout(timer); fade?.cancel(); exit?.cancel(); };
  }, [open, present]);

  if (!open && !present) return null;

  return createPortal(
    <>
    {!open && <div className="fixed inset-0 z-50" aria-hidden="true" />}
    <div inert={!open} aria-hidden={!open || undefined} className="px-safe dual-pane-right fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-6">
      <div ref={backdropRef} className="absolute inset-0 bg-black/60" onClick={onClose} aria-hidden="true" />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={`relative flex max-h-[92dvh] w-full flex-col rounded-t-3xl border border-line bg-panel shadow-[0_-8px_40px_rgba(0,0,0,.45)] outline-none sm:rounded-3xl ${size === 'lg' ? 'sm:max-w-3xl' : 'sm:max-w-lg'}`}
      >
        {/* la molla supera appena il bordo: sotto il pannello si vede lo stesso colore */}
        <div className="absolute inset-x-0 top-full h-6 bg-panel sm:hidden" aria-hidden="true" />
        <div className="flex items-center justify-between gap-3 border-b border-line py-2 pl-5 pr-2">
          <h2 id={titleId} className="font-display text-xl font-semibold">{shown.title}</h2>
          <button type="button" onClick={onClose} aria-label={t('Chiudi')} className="inline-flex h-11 w-11 items-center justify-center rounded-xl text-muted hover:bg-raised hover:text-chalk">
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto overscroll-contain px-5 py-4">{shown.children}</div>
        {shown.footer && <div className="pb-safe border-t border-line px-5 py-3">{shown.footer}</div>}
        {!shown.footer && <div className="pb-safe" />}
      </div>
    </div>
    </>,
    document.body
  );
}

import { startTransition, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { animate, EFFECTS_EASING, pop } from '../../lib/motion';
import { haptic } from '../../services/haptics';
import { BookOpen, ClipboardList, Dumbbell, LineChart, UserRound, Utensils, WifiOff } from '../ui/icons';
import { Logo } from './Logo';
import { useOnline } from '../../hooks/usePWA';
import { t } from '../../lib/i18n';

export type Tab = 'workout' | 'program' | 'nutrition' | 'library' | 'progress';

const TABS: { id: Tab; label: string; icon: typeof Dumbbell }[] = [
  { id: 'workout', label: t('Allenamento'), icon: Dumbbell },
  { id: 'program', label: t('Scheda'), icon: ClipboardList },
  { id: 'nutrition', label: t('Pasti'), icon: Utensils },
  { id: 'library', label: t('Esercizi'), icon: BookOpen },
  { id: 'progress', label: t('Progressi'), icon: LineChart }
];

interface Props {
  tab: Tab;
  onTab: (t: Tab) => void;
  accountLabel: string;
  onAccount: () => void;
  children: ReactNode;
}

export function AppShell({ tab, onTab, accountLabel, onAccount, children }: Props) {
  const online = useOnline();
  const main = useRef<HTMLElement>(null);
  const tabs = useRef<HTMLUListElement>(null);
  const first = useRef(true);
  // la voce toccata si accende subito; la sezione, che può essere lunga da disegnare, arriva appena pronta
  const [active, setActive] = useState(tab);
  // prima che la sezione sia disegnata: dopo, si vedrebbe piena per un attimo, poi vuota, poi in dissolvenza
  useLayoutEffect(() => {
    if (first.current) {
      first.current = false; // all'avvio la schermata è già pronta: nessuna dissolvenza
      return;
    }
    setActive(tab);
    // solo trasparenza: uno spostamento sposterebbe anche le barre fisse che stanno dentro la sezione
    animate(main.current, [{ opacity: 0 }, { opacity: 1 }], { duration: 200, easing: EFFECTS_EASING });
    pop(tabs.current?.querySelector('[aria-current="page"] svg'), 0.7);
  }, [tab]);
  const go = (id: Tab) => {
    if (id !== active) haptic('tick', 0.4);
    setActive(id);
    startTransition(() => onTab(id));
  };

  return (
    <div className="min-h-dvh">
      {/* Barra laterale: computer, iPad e telefoni larghi aperti (iPhone Fold), come chiedono le linee guida Apple per gli schermi «regular» */}
      <aside className="dual-pane-left fixed inset-y-0 left-0 z-30 hidden w-56 flex-col border-r border-line bg-panel px-3 pb-[calc(1.25rem+env(safe-area-inset-bottom))] pt-[calc(1.25rem+env(safe-area-inset-top))] side:flex">
        <div className="mb-8 flex items-center gap-2.5 px-2">
          <Logo />
          <span className="font-display text-2xl font-bold">Ferro</span>
        </div>
        <nav aria-label={t('Sezioni')} className="flex-1 dual:flex-none">
          <ul className="space-y-1">
            {TABS.map(({ id, label, icon: Icon }) => (
              <li key={id}>
                <button
                  type="button"
                  onClick={() => go(id)}
                data-tour={`tab-${id}`}
                  aria-current={active === id ? 'page' : undefined}
                  className={`flex h-11 w-full items-center gap-3 rounded-xl px-3 text-[15px] font-semibold transition ${active === id ? 'bg-raised text-chalk' : 'text-muted hover:text-chalk'}`}
                >
                  <Icon className={`h-5 w-5 ${active === id ? 'text-plate' : ''}`} />
                  {label}
                </button>
              </li>
            ))}
          </ul>
        </nav>
        {/* Doppio schermo: qui l'Allenamento mette foto e muscoli dell'esercizio (vedi WorkoutScreen) */}
        <div id="pane-left" className="hidden min-h-0 flex-1 overflow-y-auto px-2 py-4 dual:block" />
        <button type="button" data-tour="account" onClick={onAccount} className="flex h-12 items-center gap-3 rounded-xl px-3 text-left text-[15px] text-muted hover:bg-raised hover:text-chalk">
          <UserRound className="h-5 w-5 shrink-0" />
          <span className="truncate">{accountLabel}</span>
        </button>
      </aside>

      {/* Testata da telefono e tablet */}
      <header className="app-header pt-safe px-safe sticky top-0 z-30 border-b border-line bg-ink side:hidden">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-4">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <Logo className="h-7 w-7 shrink-0" />
            {/* nel tema Caselle qui Allenamento mette giorno, settimana e Concludi (WorkoutScreen), al posto del nome */}
            <div id="header-slot" className="peer hidden min-w-0 flex-1 has-[*]:block" />
            <span className="font-display text-xl font-bold peer-has-[*]:hidden">Ferro</span>
          </div>
          <button type="button" data-tour="account" onClick={onAccount} className="header-account inline-flex h-11 max-w-[55%] shrink-0 items-center gap-2 rounded-xl px-3 text-sm text-muted hover:text-chalk" aria-label={t('Account e impostazioni')}>
            <span className="truncate">{accountLabel}</span>
            <UserRound className="h-5 w-5 shrink-0" />
          </button>
        </div>
      </header>

      {!online && (
        <div role="status" className="flex items-center justify-center gap-2 bg-raised px-4 py-2 text-sm text-muted side:ml-56 dual:ml-[env(viewport-segment-left_1_0)]">
          <WifiOff className="h-4 w-4" /> {t('Sei offline: i dati vengono salvati e inviati appena torna la rete.')}
        </div>
      )}

      <div className="dual-pane-right px-safe side:pl-56">
        <main ref={main} className="mx-auto max-w-6xl px-4 pb-24 pt-5 sm:px-6 side:pb-10 side:pt-6 lg:px-8">{children}</main>
      </div>

      {/* Barra in basso da telefono e tablet */}
      <nav aria-label={t('Sezioni')} className="app-nav pb-safe px-safe fixed inset-x-0 bottom-0 z-40 border-t border-line bg-panel side:hidden">
        <ul ref={tabs} className="mx-auto grid h-16 max-w-xl grid-cols-5">
          {TABS.map(({ id, label, icon: Icon }) => (
            <li key={id}>
              <button
                type="button"
                onClick={() => go(id)}
                data-tour={`tab-${id}`}
                aria-current={active === id ? 'page' : undefined}
                className={`flex h-full w-full flex-col items-center justify-center gap-0.5 text-xs font-semibold transition-colors duration-200 ${active === id ? 'text-chalk' : 'text-faint'}`}
              >
                <span className="nav-mark"><Icon className={`h-6 w-6 ${active === id ? 'text-plate' : ''}`} /></span>
                {label}
              </button>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}

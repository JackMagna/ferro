import { Capacitor } from '@capacitor/core';
import { closeTop } from '../lib/backStack';

let paused = false;
/**
 * App Android coperta: schermata di blocco (anche accesa), altra app davanti. La pagina può girare ancora per un po',
 * ma a fine recupero avvisa già la notifica (WorkoutNotice.appVisible segue gli stessi eventi).
 */
export const appPaused = () => paused;

/** Tasto o gesto Indietro: chiude il pannello in cima, poi `home` (torna alla prima sezione), infine mette l'app in secondo piano. */
let home: () => boolean = () => false;
export const onBackHome = (fn: () => boolean) => {
  home = fn;
  return () => { if (home === fn) home = () => false; };
};

/** Da chiamare una volta all'avvio. */
export function initAppState() {
  if (Capacitor.getPlatform() !== 'android') return;
  void import('@capacitor/app').then(async ({ App }) => {
    await App.addListener('pause', () => { paused = true; });
    await App.addListener('resume', () => { paused = false; });
    await App.addListener('backButton', () => {
      if (!closeTop() && !home()) void App.minimizeApp();
    });
  }).catch(() => undefined);
}

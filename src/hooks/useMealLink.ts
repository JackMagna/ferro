import { useCallback, useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { readMealHash, readMealLink, type MealLink } from '../lib/mealLink';
import { todayISO } from '../lib/ids';

/** Il pasto in attesa resta solo per questa apertura dell'app (sopravvive all'accesso, non alla chiusura): non è ancora un dato salvato. */
const PENDING_KEY = 'irontrack:meal-link';
/** Link con cui Android ha aperto l'app: resta lo stesso anche dopo un ricaricamento della pagina, e va letto una volta sola. */
const LAUNCH_KEY = 'irontrack:meal-link-launch';

const session = {
  get: (key: string) => { try { return sessionStorage.getItem(key); } catch { return null; } },
  set: (key: string, value: string) => { try { sessionStorage.setItem(key, value); } catch { /* modalità privata: vale solo in memoria */ } },
  remove: (key: string) => { try { sessionStorage.removeItem(key); } catch { /* niente da togliere */ } }
};

/** Legge il pasto dall'indirizzo della pagina e lo toglie da lì, così non resta nella cronologia e non torna a ogni ricarica. */
function takeFromPage(): MealLink | null {
  const { hash, pathname, search } = window.location;
  const found = readMealHash(hash, todayISO());
  if (!found) return null;
  session.set(PENDING_KEY, hash);
  window.history.replaceState(null, '', `${pathname}${search}`);
  return found;
}

/** Pasto preparato da un assistente e arrivato con un link: dall'indirizzo della pagina o, su Android, dall'App Link. */
export function useMealLink() {
  const [link, setLink] = useState<MealLink | null>(() => takeFromPage() ?? readMealHash(session.get(PENDING_KEY) ?? '', todayISO()));

  // con l'app già aperta nel browser cambia solo la parte dopo il #
  useEffect(() => {
    const onHash = () => {
      const found = takeFromPage();
      if (found) setLink(found);
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    const receive = (url: string | undefined) => {
      const found = url ? readMealLink(url, todayISO()) : null;
      if (!found) return;
      session.set(PENDING_KEY, new URL(url!).hash);
      setLink(found);
    };
    let removed = false;
    let remove: (() => void) | undefined;
    void import('@capacitor/app').then(async ({ App }) => {
      if (removed) return;
      const launch = (await App.getLaunchUrl().catch(() => undefined))?.url;
      if (launch && session.get(LAUNCH_KEY) !== launch) {
        session.set(LAUNCH_KEY, launch);
        receive(launch);
      }
      const handle = await App.addListener('appUrlOpen', (e) => receive(e.url));
      if (removed) void handle.remove();
      else remove = () => void handle.remove();
    }).catch(() => undefined);
    return () => {
      removed = true;
      remove?.();
    };
  }, []);

  const open = useCallback((l: MealLink) => setLink(l), []);
  const clear = useCallback(() => {
    session.remove(PENDING_KEY);
    setLink(null);
  }, []);
  return { link, open, clear };
}

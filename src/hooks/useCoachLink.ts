import { useCallback, useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import {
  clearPendingCoachLink,
  findCoachLink,
  loadPendingCoachLink,
  readCoachLink,
  savePendingCoachLink,
  withoutCoachParams,
  type CoachLink
} from '../lib/coachLink';

const CLIP_CHECK_KEY = 'irontrack:coach-link-clip';
const clipboardChecked = () => { try { return localStorage.getItem(CLIP_CHECK_KEY) === '1'; } catch { return true; } };
const markClipboardChecked = () => { try { localStorage.setItem(CLIP_CHECK_KEY, '1'); } catch { /* niente */ } };

/** Testo negli appunti (plugin nativo nell'app, API del browser altrove); stringa vuota se non si può leggere. */
export async function readClipboard(): Promise<string> {
  try {
    if (Capacitor.isNativePlatform()) {
      const { Clipboard } = await import('@capacitor/clipboard');
      return (await Clipboard.read()).value ?? '';
    }
    return (await navigator.clipboard?.readText()) ?? '';
  } catch {
    return '';
  }
}

/**
 * Link della scheda mandato dal coach. Arriva dall'indirizzo della pagina (app web) o, nell'app Android,
 * dall'App Link che ha aperto Ferro (all'avvio o con l'app già aperta). Resta salvato finché l'atleta
 * non lo usa o lo scarta, così sopravvive all'accesso e alla prima configurazione.
 */
export function useCoachLink() {
  const [link, setLink] = useState<CoachLink | null>(() => {
    const fromPage = readCoachLink(window.location.href);
    if (fromPage) {
      savePendingCoachLink(fromPage);
      window.history.replaceState(null, '', withoutCoachParams(window.location.href));
      return fromPage;
    }
    return loadPendingCoachLink();
  });

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    const receive = (url: string | undefined) => {
      const found = url ? findCoachLink(url) : null;
      if (!found) return;
      savePendingCoachLink(found);
      setLink(found);
    };
    let removed = false;
    let remove: (() => void) | undefined;
    void import('@capacitor/app').then(async ({ App }) => {
      if (removed) return;
      const launch = (await App.getLaunchUrl().catch(() => undefined))?.url;
      receive(launch);
      // APK scaricato dal sito: la pagina del link ha copiato il link negli appunti prima del download.
      // Si guarda una volta sola, al primo avvio, e solo se non è già arrivato un link.
      if (!launch && !loadPendingCoachLink() && !clipboardChecked()) {
        markClipboardChecked();
        receive(await readClipboard());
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

  const clear = useCallback(() => {
    clearPendingCoachLink();
    setLink(null);
  }, []);

  return { link, clear };
}

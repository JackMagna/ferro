import { readJSON, removeKey, writeJSON } from './storage';

/**
 * Ferro Plus: acceso o spento su questo dispositivo.
 * Chi ce l'ha lo decide Firestore (`plus/{uid}`, letto da src/services/plus.ts): lo scrive solo il proprietario del
 * progetto dalla console, quindi nel codice e nelle build non c'è nessun account. Qui resta una copia locale, così
 * colori e suoni sono giusti dal primo disegno e senza rete.
 */
export const PLUS_KEY = 'irontrack:plus';

const listeners = new Set<() => void>();
let active = readJSON<unknown>(PLUS_KEY, false) === true;

export const isPlus = () => active;
export const subscribePlus = (cb: () => void) => {
  listeners.add(cb);
  return () => { listeners.delete(cb); };
};

export function setPlus(next: boolean) {
  if (next === active) return;
  active = next;
  if (next) writeJSON(PLUS_KEY, true);
  else removeKey(PLUS_KEY);
  listeners.forEach((l) => l());
}

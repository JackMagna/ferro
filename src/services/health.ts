import { readJSON, removeKey, writeJSON } from '../lib/storage';

/** Da dove arrivano (e dove vanno) peso, massa grassa e frequenza cardiaca. Una sola fonte per volta. */
export type HealthSource = 'none' | 'healthconnect';

const SOURCE_KEY = 'irontrack:health-source';
const PREFS_KEY = 'irontrack:health-prefs';
const listeners = new Set<() => void>();

export const subscribeHealth = (cb: () => void) => {
  listeners.add(cb);
  return () => { listeners.delete(cb); };
};
export const notifyHealth = () => listeners.forEach((l) => l());

export function getHealthSource(): HealthSource {
  // le versioni fino alla 2.18 avevano anche Google Health («fitbit» ancora prima): ora vale come nessuna fonte
  return readJSON<string>(SOURCE_KEY, 'none') === 'healthconnect' ? 'healthconnect' : 'none';
}
export function setHealthSource(source: HealthSource) {
  writeJSON(SOURCE_KEY, source);
  notifyHealth();
}
export const SOURCE_LABEL: Record<HealthSource, string> = { none: 'Nessuna', healthconnect: 'Health Connect' };

// resti del collegamento a Google Health, tolto dalla 2.19
['irontrack:gh-connected', 'irontrack:google-token:health'].forEach(removeKey);

/**
 * autoMeals: invia i pasti a Health Connect. È spento di default perché richiede un permesso in più.
 * autoHr: legge da solo il battito degli allenamenti appena l'orologio sincronizza.
 */
export interface HealthPrefs { autoLog: boolean; autoMeals: boolean; autoHr: boolean }
export const getHealthPrefs = (): HealthPrefs => ({ autoLog: true, autoMeals: false, autoHr: true, ...readJSON<Partial<HealthPrefs>>(PREFS_KEY, {}) });
export function setHealthPrefs(p: Partial<HealthPrefs>) {
  writeJSON(PREFS_KEY, { ...getHealthPrefs(), ...p });
  notifyHealth();
}

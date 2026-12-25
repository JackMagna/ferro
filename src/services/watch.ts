import { registerPlugin } from '@capacitor/core';
import { workoutNoticeAvailable } from './workoutNotice';
import type { HeartRateConnection } from './heartRate';
import { readJSON, removeKey, writeJSON } from '../lib/storage';
import { t } from '../lib/i18n';

/** App di Ferro per l'orologio (Wear OS, Galaxy Watch 4 e successivi): sorgenti in native/android/wear. */
const plugin = registerPlugin<{ watchStatus(): Promise<{ installed: boolean }> }>('FerroWorkout');

/** Un orologio collegato ha l'app di Ferro? */
export async function watchInstalled(): Promise<boolean> {
  if (!workoutNoticeAvailable()) return false;
  return plugin.watchStatus().then((s) => s.installed).catch(() => false);
}

const KEY = 'irontrack:watch-hr';
export const isWatchHeartRateOn = () => workoutNoticeAvailable() && readJSON<boolean>(KEY, false) === true;
export function setWatchHeartRate(on: boolean) {
  if (on) writeJSON(KEY, true);
  else removeKey(KEY);
}

/** Il battito dell'orologio come se fosse un sensore collegato. A leggerlo è l'app sull'orologio, qui non c'è niente da chiudere. */
export const watchHeartRate = (): HeartRateConnection => ({ deviceName: t('Orologio'), watch: true, disconnect: () => undefined });
